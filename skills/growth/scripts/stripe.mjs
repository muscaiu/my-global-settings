// First checkout totals for known prices only. No account-wide sales attribution.
const [site,window]=process.argv.slice(2);
const env=process.env;
const key=env.STRIPE_SECRET_KEY;
const prices=[env.STRIPE_PRO_PRICE_ID,env.STRIPE_ONE_OFF_PRICE_ID];
const lookup=['hml_monthly_usd_v1','hml_lifetime_usd_v1'];
const valid=site==='HowMuchLeft'||(site==='Costility'&&prices.every(p=>p?.startsWith('price_')));
if (!valid || !['7','28'].includes(window) || !/^[sr]k_live_/.test(key||'')) process.exit(2);

async function aggregate() {
  const until=Math.floor(Date.now()/1000);
  const params=new URLSearchParams({limit:'100',status:'complete','expand[]':'data.line_items',
    'created[gte]':String(until-Number(window)*86400),'created[lt]':String(until)});
  const customers = new Set();
  const totals={};
  let checkouts=0, cursor;
  do {
    if (cursor) params.set('starting_after', cursor);
    const res=await fetch('https://api.stripe.com/v1/checkout/sessions?'+params,{
      method:'GET', redirect:'error', signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Bearer '+key}
    });
    if(!res.ok) throw Error();
    const page=await res.json();
    for(const s of page.data) {
      if(!s.livemode || s.payment_status!=='paid' || s.amount_total<=0) continue;
      const lines=s.line_items;
      if(!lines?.data?.length || lines.has_more) throw Error();
      const matches=lines.data.every(({price})=>site==='Costility' ?
        prices.includes(price?.id) : lookup.includes(price?.lookup_key));
      if(!matches) continue;
      checkouts++;
      if(s.customer) customers.add(s.customer);
      totals[s.currency]=(totals[s.currency]||0)+s.amount_total;
    }
    cursor=page.has_more ? page.data.at(-1).id : null;
  } while(cursor);
  return {paidCheckouts:checkouts, distinctStripeCustomers:customers.size,
    grossMinorUnits:totals, scope:'Completed paid checkouts created in window at known prices. Includes tax, excludes renewals and store sales. Refunds not deducted.'};
}
aggregate().then(result=>console.log(JSON.stringify(result))).catch(()=>{process.exitCode=1;});
