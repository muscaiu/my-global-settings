// Read-only aggregator for the Mac. Never persist accounts or credentials.
import { readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const home = homedir();
const seo = join(home, '.t3/projects/seo');
const run = promisify(execFile);
const sites = ['Costility','HowMuchLeft','Memodesk','ClinicHub','ChirieOK','Zelot','Portfolio','SpeakInstead'];
// Old asset names still count: the app was SayItAll until 0.2.6.
const releases = {
  HowMuchLeft: {repo:'howmuchleft-releases', dmg:['HowMuchLeft.dmg']},
  SpeakInstead: {repo:'dictation-releases', dmg:['SpeakInstead.dmg','SayItAll.dmg']},
};
// No sign-in and no payments yet, so a missing number here is not a failure.
const notApplicable = {SpeakInstead:['accounts','stripe']};
const day = 86400000;
function iso(ms) { return new Date(ms).toISOString().slice(0,10); }

export function search(rows, site, end, days) {
  const values = new Map(rows.filter(r=>r.site===site).map(r=>[r.date,r]));
  function period(offset) {
    const dates = Array.from({length:days}, (_,i)=>iso(end-(offset+i)*day));
    if (!dates.every(d=>values.has(d))) return null;
    const sum = k=>dates.reduce((n,d)=>n+values.get(d)[k],0);
    return {from:dates.at(-1), to:dates[0], impressions:sum('impressions'), clicks:sum('clicks')};
  }
  return {current:period(0), previous:period(days)};
}

async function downloads(site) {
  const {repo,dmg} = releases[site];
  const {stdout} = await run('gh', ['api','--paginate',
    `repos/muscaiu/${repo}/releases?per_page=100`,'--jq',
    `.[] | select(.draft==false) | .assets[] | select(${dmg.map(n=>`.name=="${n}"`).join(' or ')}) | .download_count`],
    {timeout:20000});
  if (!stdout.trim()) throw Error();
  const counts=stdout.trim().split(/\s+/).map(Number);
  if (!counts.every(Number.isSafeInteger)) throw Error();
  return {publicDmgDownloadsAllTime:counts.reduce((a,b)=>a+b,0),assets:counts.length};
}

async function paid(site, days) {
  const keys = site==='Costility' ? 'STRIPE_SECRET_KEY,STRIPE_PRO_PRICE_ID,STRIPE_ONE_OFF_PRICE_ID' : 'STRIPE_SECRET_KEY';
  const {stdout} = await run(join(home,'.local/bin/vault'), [
    'run',site.toLowerCase(),'dev','--only',keys,'--',process.execPath,
    join(fileURLToPath(new URL('.',import.meta.url)),'stripe.mjs'),site,String(days)
  ],{timeout:35000});
  return JSON.parse(stdout);
}

async function safe(fn) {
  try { return (await fn()) ?? null; } catch { return null; }
}

async function main() {
  const [arg='all', window='7'] = process.argv.slice(2);
  const target = ({hml:'howmuchleft',crismus:'portfolio','next-portofolio':'portfolio'})[arg.toLowerCase()] || arg.toLowerCase();
  const selected=sites.filter(s=>target==='all'||s.toLowerCase()===target);
  const days=Number(window);
  if (!selected.length || ![7,28].includes(days)) {
    console.error('Use all or '+sites.join(', ')+' followed by 7 or 28'); process.exitCode=2; return;
  }
  const counts = await safe(()=>import(pathToFileURL(join(seo,'scripts/account-counts.mjs'))));
  const file=join(seo,'data/dashboard/daily.json');
  const daily=await safe(()=>JSON.parse(readFileSync(file,'utf8')));
  const now=Date.now();
  // Search Console recently closed days can be incomplete. Use a fixed common cut-off.
  const end=Date.parse(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Los_Angeles'}).format(now))-3*day;
  const output={asOf:new Date(now).toISOString(), rollingDays:days,
    searchSnapshot:await safe(()=>statSync(file).mtime.toISOString()),
    searchStale:await safe(()=>now-statSync(file).mtimeMs>48*3600000),
    missing:'null means unavailable. Search uses calendar days, accounts and checkouts use rolling days.', sites:{}};
  for (const site of selected) {
    const row=output.sites[site]={search:await safe(()=>search(daily,site,end,days))};
    if (['Costility','Memodesk','ClinicHub','HowMuchLeft'].includes(site)) {
      const account=await safe(()=>counts.pullAppwriteUsers(counts.APPWRITE_APPS.find(a=>a.site===site)));
      row.accounts=account && {external:account.total, excluded:account.excluded,
        verifiedOnly:site==='Costility', new:account['new'+days], previousNew:account['prevNew'+days],
        lastAccessInWindow:account['active'+days], proLabel:account.proLabel, lifetimeLabel:account.lifetimeLabel};
    }
    if (releases[site]) row.github=await safe(()=>downloads(site));
    if (notApplicable[site]) row.notApplicable=notApplicable[site];
    if (['Costility','HowMuchLeft'].includes(site)) row.stripe=await safe(()=>paid(site,days));
  }
  console.log(JSON.stringify(output,null,2));
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main();
