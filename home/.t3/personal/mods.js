// ~/.t3/personal/mods.js
// Personal T3 Code (Nightly) mods — auto-reloaded whenever you save this file.
//
// Shortcuts:
//   Cmd+E       -> Play latest reply (smart brief) / Stop reading
//   Cmd+Shift+E -> Play latest reply in FULL verbatim
//   Cmd+;       -> Toggle Autoplay on/off (default: ON)
//   Shift+Click -> Click any reply's speaker button to read it in FULL verbatim
//
// Autoplay triggers when:
//   1. The open thread you're viewing finishes a turn.
//   2. You switch to a thread that has the green "Done" indicator.

(() => {
  if (window.__t3PersonalModsLoaded) return;
  window.__t3PersonalModsLoaded = true;

  // --- Config (edit freely; saving reloads T3 automatically) ---
  const AUTOPLAY_STORAGE_KEY = "t3-personal:autoplay-enabled";
  const REQUIRE_WINDOW_FOCUS = true; // Set false to autoplay even if T3 is visible on another monitor
  const SETTLE_DELAY_MS = 450; // Wait after turn/switch so React paints final Read Aloud button
  const RETRY_INTERVAL_MS = 250;
  const MAX_RETRIES = 10;

  // Smart speech tuning
  const SMART_SPEECH_ENABLED = true;
  const REWRITER_ENABLED = true;
  const REWRITER_URL = "http://127.0.0.1:11435/rewrite";
  const SUMMARY_URL = "http://127.0.0.1:11435/summary";
  const REWRITER_WARM_URL = "http://127.0.0.1:11435/warm";
  const REWRITER_TIMEOUT_MS = 10000;
  const REWRITER_MIN_CHARS = 120; // Ultra-short plain replies speak directly with 0ms delay
  const SMART_SHORT_THRESHOLD = 320; // Fallback filter threshold if rewriter service is unavailable
  const SMART_OPENING_LIMIT = 240;
  const SMART_TOTAL_LIMIT = 360;

  const rewriteCache = new Map();
  let bypassSmartSpeechUntil = 0;

  // --- Smart Speech Filter (wraps fetch before T3's bundle loads) ---
  function cleanForSpeech(raw) {
    let text = String(raw || "");

    // Remove "Local changes: ..." footer line if present
    text = text.replace(/(?:^|\n)\s*Local changes:[^\n]*/gi, "");

    // Drop "(replaced ...)" parentheticals and quoted non-English strings
    text = text.replace(/\(\s*replaced\b[^)\n]*\)/gi, "");
    text = text.replace(/"[^"\n]*[^\x00-\x7F][^"\n]*"\s*\/\s*("[^"\n]+")/g, "$1");
    text = text.replace(/"[^"\n]*[^\x00-\x7F][^"\n]*"/g, "");
    // Replace full URLs with just their hostname
    text = text.replace(/https?:\/\/(?:www\.)?([a-z0-9.-]+)(?:\/[^\s)\]]*)?/gi, "$1");

    // Simplify localhost/IP:port strings
    text = text.replace(/\b(?:127\.0\.0\.1|localhost):\d+\b/gi, "localhost");

    // Speak keyboard shortcuts naturally
    text = text
      .replace(/⌘/g, "Command ")
      .replace(/⌥/g, "Option ")
      .replace(/⇧/g, "Shift ")
      .replace(/\bCmd\+/gi, "Command ")
      .replace(/\bShift\+/gi, "Shift ")
      .replace(/\bOpt(?:ion)?\+/gi, "Option ");

    // Simplify nightly version strings like 0.1.18-nightly.20261220.6533
    text = text.replace(/\b\d+\.\d+\.\d+-nightly\.\d+\.(\d+)\b/gi, "nightly $1");

    // Strip UUIDs
    text = text.replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      "",
    );

    // Strip standalone hex hashes / commit SHAs (7-40 hex chars containing both letters & digits)
    text = text.replace(/\b(?:commit\s+)?(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b/gi, "");

    // Strip multi-segment file paths (keep single-word URL routes like /signup -> signup)
    text = text.replace(
      /(?:^|(?<=[\s(\["'`]))(?:~\/|\.{1,2}\/|\/[A-Za-z0-9._-]+\/)[A-Za-z0-9._/@-]+(?::\d+(?:-\d+)?)?/g,
      "",
    );
    text = text.replace(
      /(?:^|(?<=[\s(\["'`]))\/([a-z][a-z0-9_-]{1,24})\b/gi,
      "$1",
    );
    text = text.replace(
      /\b(?:[A-Za-z0-9._-]+\/){2,}[A-Za-z0-9._-]+(?::\d+(?:-\d+)?)?/g,
      "",
    );
    // Strip 1-slash paths that end in a file extension (keeps phrases like ON/OFF or owner/repo)
    text = text.replace(
      /\b[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.[a-z0-9]{1,6}(?::\d+(?:-\d+)?)?\b/gi,
      "",
    );

    // Strip standalone filenames with common code/config extensions and line-number ranges
    text = text.replace(
      /\b[A-Za-z0-9._-]+\.(?:js|ts|tsx|jsx|mjs|cjs|py|sh|zsh|md|json|plist|yml|yaml|toml|css|html|gguf|log|txt|swift|m)\b(?:\s*[·:,]\s*(?:lines?\s*)?L?\d+(?:\s*(?:[-–—]|to|through)\s*L?\d+)?)?/gi,
      "",
    );
    text = text.replace(/(?:^|\s)[·•,]?\s*(?:lines?\s+\d+(?:\s*(?:[-–—]|to|through)\s*\d+)?|L\d+(?:[-–—]L?\d+)?)\b/gi, " ");

    // Drop noisy CLI flags like --force or -rf when standing alone
    text = text.replace(/(?:^|\s)--[a-z0-9-]+(?:=\S+)?/gi, " ");

    // Collapse empty parentheses/brackets left behind after stripping IDs/URLs
    text = text.replace(/\(\s*(?:commit|sha|id|hash|pr)?\s*[,;:\-–—]*\s*\)/gi, "");
    text = text.replace(/\[\s*[,;:\-–—]*\s*\]/g, "");

    // Normalize spacing while preserving paragraph breaks
    text = text
      .replace(/[ \t]+/g, " ")
      .replace(/ *([,.;:!?])/g, "$1")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    return text;
  }

  function splitSentences(text) {
    // Split on sentence-ending punctuation followed by whitespace or line break
    return text
      .split(/(?<=[.!?…])\s+|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }

  function isBulletLine(line) {
    return /^(?:[-•*–—]|\d+[.)])\s+/.test(line) || /^[A-Z][A-Za-z0-9 ]{1,24}:\s/.test(line);
  }

  function isNoisyFragment(s) {
    // Skip fragments that are mostly punctuation/symbols or tiny labels like "Files created:"
    const words = s.match(/[A-Za-zÀ-ÿ0-9]{2,}/g) || [];
    if (words.length < 3) return true;
    if (/^[A-Za-z0-9 _-]+:\s*$/.test(s)) return true;
    return false;
  }

  function smartSpeechText(raw) {
    if (!SMART_SPEECH_ENABLED) return raw;
    // Never rewrite T3's own Settings voice preview line
    if (/^This is T3 Code\./i.test(raw.trim())) return raw;

    const cleaned = cleanForSpeech(raw);
    if (!cleaned) return raw;
    if (cleaned.length <= SMART_SHORT_THRESHOLD) return cleaned;

    const lines = cleaned
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);

    const proseSentences = [];
    const fallbackSentences = [];

    for (const line of lines) {
      const bullet = isBulletLine(line);
      const normalized = bullet ? line.replace(/^(?:[-•*–—]|\d+[.)])\s+/, "") : line;
      for (const s of splitSentences(normalized)) {
        if (isNoisyFragment(s)) continue;
        fallbackSentences.push(s);
        if (!bullet) proseSentences.push(s);
      }
    }

    // Prefer prose over bullet walls; fall back to bullets if the whole reply is a list
    const pool = proseSentences.length > 0 ? proseSentences : fallbackSentences;
    if (pool.length === 0) {
      return cleaned.slice(0, SMART_TOTAL_LIMIT).trim();
    }

    // 1. Opening takeaway: take first 1-3 meaningful sentences up to SMART_OPENING_LIMIT
    const picked = [];
    let length = 0;
    for (let i = 0; i < pool.length && picked.length < 3; i++) {
      let s = pool[i];
      // Clean dangling list lead-in colon if we aren't reading the bullets below it
      if (s.endsWith(":") && proseSentences.length > 0) {
        if (picked.length > 0) continue;
        s = s.slice(0, -1) + ".";
      }
      if (picked.length > 0 && length + s.length + 1 > SMART_OPENING_LIMIT) break;
      picked.push(s);
      length += s.length + 1;
    }

    // 2. Closing question or distinct final wrap-up sentence
    const last = pool[pool.length - 1];
    if (last && !picked.includes(last) && !last.endsWith(":")) {
      const isQuestion = last.endsWith("?");
      const fitsBudget = length + last.length + 1 <= SMART_TOTAL_LIMIT;
      if (fitsBudget || (isQuestion && length + last.length + 1 <= SMART_TOTAL_LIMIT + 100)) {
        picked.push(last);
      }
    }

    const result = picked.join(" ").trim();
    if (!result) return cleaned.slice(0, SMART_TOTAL_LIMIT).trim();
    return result;
  }

  function needsSpokenRewrite(raw) {
    const t = raw.trim();
    if (t.length > REWRITER_MIN_CHARS) return true;
    return /https?:\/\/|\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+|[⌘⌥⇧→—]|^\s*[-•*]\s/m.test(t);
  }

  async function rewriteWithLocalService(origFetch, raw) {
    if (!REWRITER_ENABLED) return null;
    if (/^This is T3 Code\./i.test(raw.trim())) return null;
    if (!needsSpokenRewrite(raw)) return null;

    const cached = rewriteCache.get(raw);
    if (cached) return cached;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REWRITER_TIMEOUT_MS);
    const t0 = performance.now();
    try {
      const resp = await origFetch(REWRITER_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        signal: controller.signal,
        body: JSON.stringify({ text: raw }),
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      const spoken = typeof data?.spoken === "string" ? data.spoken.trim() : "";
      if (!spoken || spoken.length < 10) return null;

      if (rewriteCache.size >= 30) {
        const oldestKey = rewriteCache.keys().next().value;
        rewriteCache.delete(oldestKey);
      }
      rewriteCache.set(raw, spoken);
      const ms = Math.round(performance.now() - t0);
      console.info(
        `[t3-personal-mods] Rewritten (${data.model || "local"}, ${ms}ms): ${raw.length} -> ${spoken.length} chars`,
      );
      return spoken;
    } catch (err) {
      console.warn("[t3-personal-mods] Rewriter unavailable, using instant filter:", err);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  // Some agents put only the spoken-summary audio and the "Local changes" line in their last
  // message. Nothing is left to speak then, so use the summary text say-summary kept for the thread.
  function isOnlyFooter(raw) {
    const rest = String(raw || "").replace(/!?\[Spoken summary\](?:\([^)]*\))?/gi, "");
    return cleanForSpeech(rest).replace(/Spoken summary/gi, "").trim() === "";
  }

  async function savedThreadSummary(origFetch) {
    try {
      const route = location.hash.startsWith("#/")
        ? location.hash.slice(1).split("?")[0]
        : location.pathname;
      const segs = route.split("/").filter(Boolean);
      if (segs[0] === "threads") segs.shift();
      const thread = decodeURIComponent(segs[1] || "");
      const resp = await origFetch(`${SUMMARY_URL}?thread=${encodeURIComponent(thread)}`, {
        cache: "no-store",
        signal: AbortSignal.timeout(2000),
      });
      return resp.ok ? (await resp.json()).spoken || null : null;
    } catch {
      return null;
    }
  }

  function installSpeechFetchInterceptor() {
    if (window.__t3PersonalFetchWrapped || typeof window.fetch !== "function") return;
    window.__t3PersonalFetchWrapped = true;

    const origFetch = window.fetch.bind(window);
    const SYNTHESIS_STREAM_RE = /\/api\/voice\/synthesis\/[^/]+\/stream(?:\?|$)/;

    window.fetch = async function patchedFetch(input, init) {
      try {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input instanceof Request
                ? input.url
                : "";
        const method = (
          init?.method ||
          (input instanceof Request ? input.method : "GET")
        ).toUpperCase();

        if (method === "POST" && SYNTHESIS_STREAM_RE.test(url)) {
          const bypass = Date.now() < bypassSmartSpeechUntil;
          bypassSmartSpeechUntil = 0;

          if (!bypass && SMART_SPEECH_ENABLED) {
            let rawBody = null;
            if (init && init.body != null) {
              if (typeof init.body === "string") {
                rawBody = init.body;
              } else if (init.body instanceof Uint8Array || init.body instanceof ArrayBuffer) {
                rawBody = new TextDecoder().decode(init.body);
              }
            } else if (input instanceof Request) {
              rawBody = await input.clone().text();
            }

            if (rawBody) {
              const payload = JSON.parse(rawBody);
              const isJumpFromMidReply = typeof payload?.from === "number" && payload.from > 0;
              if (
                !isJumpFromMidReply &&
                typeof payload?.text === "string" &&
                payload.text.trim().length > 0
              ) {
                const beforeLen = payload.text.length;
                const aiSpoken = isOnlyFooter(payload.text)
                  ? await savedThreadSummary(origFetch)
                  : await rewriteWithLocalService(origFetch, payload.text);
                const rewritten = aiSpoken || smartSpeechText(payload.text);
                if (rewritten && rewritten !== payload.text) {
                  window.__t3LastSpoken = {
                    raw: payload.text,
                    spoken: rewritten,
                    source: aiSpoken ? "rewriter" : "instant-filter",
                    at: new Date().toISOString(),
                  };
                  payload.text = rewritten;
                  const newBody = JSON.stringify(payload);
                  console.info(
                    `[t3-personal-mods] Speaking (${aiSpoken ? "rewriter" : "fallback"}, ${beforeLen} -> ${rewritten.length} chars): ${rewritten}`,
                  );

                  const headers = new Headers(
                    init?.headers || (input instanceof Request ? input.headers : undefined),
                  );
                  headers.delete("content-length");
                  if (!headers.has("content-type")) {
                    headers.set("content-type", "application/json");
                  }
                  const nextInit = {
                    ...(init || {}),
                    method: "POST",
                    headers,
                    body: newBody,
                  };
                  if (input instanceof Request) {
                    if (nextInit.signal === undefined) nextInit.signal = input.signal;
                    if (nextInit.credentials === undefined) nextInit.credentials = input.credentials;
                  }
                  delete nextInit.duplex;
                  return origFetch(url, nextInit);
                }
              }
            }
          }
        }
      } catch (err) {
        console.warn("[t3-personal-mods] Smart speech interceptor fallback:", err);
      }

      return origFetch(input, init);
    };
  }

  // Install immediately (runs before T3's main module)
  installSpeechFetchInterceptor();

  // The "Spoken summary" audio at the end of replies is for the iPhone app. The Mac speaks its own
  // summary, so hide it here (only that link; other audio in replies still shows).
  function hideSpokenSummaryLinks() {
    const style = document.createElement("style");
    style.id = "t3-personal-hide-spoken-summary";
    style.textContent =
      '[data-markdown-copy*="Spoken summary"][data-markdown-copy*="/.t3/personal/summaries/"] { display: none !important; }';
    (document.head || document.documentElement).appendChild(style);
  }
  hideSpokenSummaryLinks();

  // Silently pre-warm local rewriter on startup so the first reply is instant
  if (REWRITER_ENABLED && typeof window.fetch === "function") {
    fetch(REWRITER_WARM_URL, { method: "POST" }).catch(() => {});
  }

  // --- Helpers ---
  function isAutoplayEnabled() {
    const raw = localStorage.getItem(AUTOPLAY_STORAGE_KEY);
    return raw === null ? true : raw === "true";
  }

  function setAutoplayEnabled(enabled) {
    localStorage.setItem(AUTOPLAY_STORAGE_KEY, String(enabled));
  }

  function showToast(text) {
    let el = document.getElementById("t3-personal-mods-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "t3-personal-mods-toast";
      Object.assign(el.style, {
        position: "fixed",
        right: "16px",
        bottom: "16px",
        zIndex: "99999",
        padding: "6px 12px",
        borderRadius: "8px",
        fontSize: "12px",
        fontWeight: "500",
        fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif",
        background: "rgba(24, 24, 27, 0.92)",
        color: "#fafafa",
        border: "1px solid rgba(255, 255, 255, 0.14)",
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.3)",
        pointerEvents: "none",
        opacity: "0",
        transition: "opacity 150ms ease",
      });
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.opacity = "1";
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(() => {
      el.style.opacity = "0";
    }, 1800);
  }

  function getStopGenerationButton() {
    return document.querySelector(
      'button[aria-label="Stop generation"], button[aria-label="Stopping"]',
    );
  }

  function isThreadWorking() {
    return Boolean(getStopGenerationButton());
  }

  function getReadAloudToolbar() {
    return document.querySelector('[role="toolbar"][aria-label="Read aloud"]');
  }

  function isCurrentlyReading() {
    if (getReadAloudToolbar()) return true;
    return Boolean(
      document.querySelector(
        'button[aria-label="Stop reading"], button[aria-label="Read aloud"][aria-pressed="true"]',
      ),
    );
  }

  function getTimelineReadAloudButtons() {
    const toolbar = getReadAloudToolbar();
    return Array.from(document.querySelectorAll('button[aria-label="Read aloud"]')).filter(
      (btn) => !(toolbar && toolbar.contains(btn)),
    );
  }

  function getLatestReadAloudButton() {
    const buttons = getTimelineReadAloudButtons();
    return buttons.length > 0 ? buttons[buttons.length - 1] : null;
  }

  function getLatestMessageTextSignature() {
    const blocks = document.querySelectorAll('[data-thread-find-text="true"]');
    if (blocks.length === 0) return "";
    const last = blocks[blocks.length - 1];
    const txt = (last.textContent || "").trim();
    return `${blocks.length}:${txt.length}:${txt.slice(0, 80)}:${txt.slice(-80)}`;
  }

  function stopReading() {
    const toolbar = getReadAloudToolbar();
    const barStop = toolbar?.querySelector('button[aria-label="Stop reading"]');
    if (barStop) {
      barStop.click();
      return true;
    }
    const anyStop = document.querySelector('button[aria-label="Stop reading"]');
    if (anyStop) {
      anyStop.click();
      return true;
    }
    return false;
  }

  function toggleReadLatestReply(fullVerbatim = false) {
    if (isCurrentlyReading()) {
      stopReading();
      return;
    }
    const latestBtn = getLatestReadAloudButton();
    if (!latestBtn) {
      showToast("No reply ready to read aloud");
      return;
    }
    if (fullVerbatim) {
      bypassSmartSpeechUntil = Date.now() + 2000;
      showToast("Reading full reply");
    }
    latestBtn.click();
  }

  function hasGreenDoneSign(el) {
    return Boolean(el && el.querySelector(".text-success-foreground, .bg-success"));
  }

  function getActiveSidebarThreadKey() {
    const active = document.querySelector('[data-sidebar-row][aria-current="page"]');
    return active?.getAttribute("data-sidebar-row") || null;
  }

  const TOGGLE_BTN_ID = "t3-personal-autoplay-toggle";

  const ICON_SPEAKER_ON = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/></svg>`;
  const ICON_SPEAKER_OFF = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/></svg>`;

  function styleToggleButton(btn, enabled) {
    btn.setAttribute("aria-pressed", String(enabled));
    btn.setAttribute(
      "aria-label",
      enabled ? "Autoplay speech: ON (Cmd+;)" : "Autoplay speech: OFF (Cmd+;)",
    );
    btn.title = enabled
      ? "Autoplay speech: ON (⌘;) — click to turn off"
      : "Autoplay speech: OFF (⌘;) — click to turn on";
    btn.innerHTML = enabled ? ICON_SPEAKER_ON : ICON_SPEAKER_OFF;
    Object.assign(btn.style, {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      width: "30px",
      height: "30px",
      marginLeft: "6px",
      flexShrink: "0",
      borderRadius: "9999px",
      cursor: "pointer",
      transition:
        "background 150ms ease, color 150ms ease, opacity 150ms ease, border-color 150ms ease",
      border: enabled ? "1px solid rgba(34, 197, 94, 0.35)" : "1px solid transparent",
      background: enabled ? "rgba(34, 197, 94, 0.14)" : "transparent",
      color: enabled ? "var(--success-foreground, #22c55e)" : "var(--muted-foreground, #888)",
      opacity: enabled ? "1" : "0.65",
    });
  }

  function updateAllToggleButtons() {
    const enabled = isAutoplayEnabled();
    document.querySelectorAll(`[data-t3-personal-toggle="autoplay"]`).forEach((btn) => {
      styleToggleButton(btn, enabled);
    });
  }

  function toggleAutoplay() {
    const next = !isAutoplayEnabled();
    setAutoplayEnabled(next);
    if (!next && isCurrentlyReading()) {
      stopReading();
    }
    updateAllToggleButtons();
    showToast(`Autoplay speech: ${next ? "ON" : "OFF"}`);
  }

  function ensureAutoplayToggleButton() {
    const footers = document.querySelectorAll('[data-chat-composer-footer="true"]');
    const enabled = isAutoplayEnabled();
    for (const footer of footers) {
      let btn = footer.querySelector(`[data-t3-personal-toggle="autoplay"]`);
      if (!btn) {
        btn = document.createElement("button");
        btn.id = TOGGLE_BTN_ID;
        btn.type = "button";
        btn.setAttribute("data-t3-personal-toggle", "autoplay");
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleAutoplay();
        });
        btn.addEventListener("mouseenter", () => {
          btn.style.opacity = "1";
          if (!isAutoplayEnabled()) btn.style.background = "rgba(128, 128, 128, 0.14)";
        });
        btn.addEventListener("mouseleave", () => {
          styleToggleButton(btn, isAutoplayEnabled());
        });
        styleToggleButton(btn, enabled);
        footer.appendChild(btn);
      }
    }
  }

  // --- Feature 1: Hotkeys ---
  window.addEventListener(
    "keydown",
    (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;

      // Cmd+E -> Play latest reply (smart brief) / Stop reading
      if (!e.shiftKey && e.code === "KeyE") {
        e.preventDefault();
        e.stopPropagation();
        toggleReadLatestReply(false);
        return;
      }

      // Cmd+Shift+E -> Play latest reply in FULL verbatim / Stop reading
      if (e.shiftKey && e.code === "KeyE") {
        e.preventDefault();
        e.stopPropagation();
        toggleReadLatestReply(true);
        return;
      }

      // Cmd+; -> Toggle autoplay
      if (!e.shiftKey && e.code === "Semicolon") {
        e.preventDefault();
        e.stopPropagation();
        toggleAutoplay();
      }
    },
    true,
  );

  // --- Feature 2 & 3: Autoplay on turn finish + switching to green "Done" threads ---
  let currentRoute = location.href;
  let lastActiveThreadKey = null;
  let wasWorking = false;
  let wasInterrupted = false;
  let lastBtnBeforeRun = null;
  let lastSigBeforeRun = "";
  let pendingTimer = null;
  let pendingUnreadClick = null; // { key: string | null, routeBefore: string, at: number }
  const UNREAD_GRACE_MS = 1500;
  const unreadDoneSeenAt = new Map();
  const autoplayedButtons = new WeakSet();

  function cancelPendingAutoplay() {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
  }

  function hasRecentUnreadDone(key) {
    const ts = unreadDoneSeenAt.get(key);
    return ts !== undefined && Date.now() - ts < UNREAD_GRACE_MS;
  }

  function syncUnreadDoneKeys() {
    const now = Date.now();
    const rows = document.querySelectorAll("[data-sidebar-row]");
    for (const row of rows) {
      const key = row.getAttribute("data-sidebar-row");
      if (!key) continue;
      const isActive = row.getAttribute("aria-current") === "page";
      if (hasGreenDoneSign(row)) {
        if (!isActive) unreadDoneSeenAt.set(key, now);
      } else if (!isActive) {
        const ts = unreadDoneSeenAt.get(key);
        if (ts !== undefined && now - ts >= UNREAD_GRACE_MS) {
          unreadDoneSeenAt.delete(key);
        }
      }
    }
  }

  function resetRouteState() {
    cancelPendingAutoplay();
    currentRoute = location.href;
    wasWorking = false;
    wasInterrupted = false;
    lastBtnBeforeRun = getLatestReadAloudButton();
    lastSigBeforeRun = getLatestMessageTextSignature();
  }

  // Capture Shift+Click on speaker buttons (full read) and clicks on green-badge rows
  document.addEventListener(
    "pointerdown",
    (e) => {
      const target = e.target;
      if (!(target instanceof Element)) return;

      if (e.shiftKey && target.closest('button[aria-label="Read aloud"]')) {
        bypassSmartSpeechUntil = Date.now() + 2000;
      }

      const row = target.closest('[data-sidebar-row], [role="option"]');
      if (row && hasGreenDoneSign(row)) {
        const key = row.getAttribute("data-sidebar-row");
        if (key) unreadDoneSeenAt.set(key, Date.now());
        pendingUnreadClick = { key, routeBefore: location.href, at: Date.now() };
      }
    },
    true,
  );

  document.addEventListener(
    "click",
    (e) => {
      const target = e.target;
      if (target instanceof Element && target.closest('button[aria-label="Stop generation"]')) {
        wasInterrupted = true;
      }
    },
    true,
  );

  function canAutoplayNow(expectedRoute) {
    if (location.href !== expectedRoute) return false;
    if (!isAutoplayEnabled()) return false;
    if (isThreadWorking()) return false;
    if (document.visibilityState !== "visible") return false;
    if (REQUIRE_WINDOW_FOCUS && !document.hasFocus()) return false;
    if (isCurrentlyReading()) return false;
    return true;
  }

  function tryAutoplayLatest(expectedRoute, requireNewMessage, attempt = 0) {
    pendingTimer = null;

    if (requireNewMessage && wasInterrupted) return;
    if (!canAutoplayNow(expectedRoute)) return;

    const latestBtn = getLatestReadAloudButton();
    const latestSig = getLatestMessageTextSignature();

    const ready = requireNewMessage
      ? Boolean(latestBtn) &&
        !autoplayedButtons.has(latestBtn) &&
        (latestBtn !== lastBtnBeforeRun || (latestSig !== "" && latestSig !== lastSigBeforeRun))
      : Boolean(latestBtn) && !autoplayedButtons.has(latestBtn);

    if (!ready) {
      if (attempt < MAX_RETRIES) {
        pendingTimer = setTimeout(
          () => tryAutoplayLatest(expectedRoute, requireNewMessage, attempt + 1),
          RETRY_INTERVAL_MS,
        );
      }
      return;
    }

    autoplayedButtons.add(latestBtn);
    lastBtnBeforeRun = latestBtn;
    lastSigBeforeRun = latestSig;
    latestBtn.click();
  }

  function triggerUnreadSwitchAutoplay(route) {
    if (!isAutoplayEnabled()) return;
    if (isCurrentlyReading()) stopReading();
    cancelPendingAutoplay();
    pendingTimer = setTimeout(() => tryAutoplayLatest(route, false, 0), SETTLE_DELAY_MS);
  }

  let checkScheduled = false;
  function checkState() {
    checkScheduled = false;

    ensureAutoplayToggleButton();
    syncUnreadDoneKeys();

    const routeChanged = location.href !== currentRoute;
    const activeKey = getActiveSidebarThreadKey();
    const activeKeyChanged = activeKey !== null && activeKey !== lastActiveThreadKey;

    if (routeChanged) {
      resetRouteState();
    }

    if (activeKeyChanged) {
      const prevKey = lastActiveThreadKey;
      lastActiveThreadKey = activeKey;

      const clickedUnread =
        pendingUnreadClick &&
        Date.now() - pendingUnreadClick.at < 2000 &&
        (pendingUnreadClick.key === activeKey || pendingUnreadClick.key === null);

      if (prevKey !== null && (hasRecentUnreadDone(activeKey) || clickedUnread)) {
        unreadDoneSeenAt.delete(activeKey);
        pendingUnreadClick = null;
        triggerUnreadSwitchAutoplay(location.href);
        return;
      }
    } else if (
      routeChanged &&
      pendingUnreadClick &&
      Date.now() - pendingUnreadClick.at < 2000 &&
      location.href !== pendingUnreadClick.routeBefore
    ) {
      if (pendingUnreadClick.key) unreadDoneSeenAt.delete(pendingUnreadClick.key);
      pendingUnreadClick = null;
      triggerUnreadSwitchAutoplay(location.href);
      return;
    }

    const stopBtn = getStopGenerationButton();
    const workingNow = Boolean(stopBtn);
    if (stopBtn && stopBtn.getAttribute("aria-label") === "Stopping") {
      wasInterrupted = true;
    }

    if (workingNow && !wasWorking) {
      cancelPendingAutoplay();
      wasWorking = true;
      wasInterrupted = stopBtn?.getAttribute("aria-label") === "Stopping";
      lastBtnBeforeRun = getLatestReadAloudButton();
      lastSigBeforeRun = getLatestMessageTextSignature();
      return;
    }

    if (!workingNow && wasWorking) {
      const routeSnapshot = currentRoute;
      const interruptedSnapshot = wasInterrupted;
      wasWorking = false;
      wasInterrupted = false;

      if (!interruptedSnapshot && isAutoplayEnabled()) {
        cancelPendingAutoplay();
        pendingTimer = setTimeout(() => tryAutoplayLatest(routeSnapshot, true, 0), SETTLE_DELAY_MS);
      }
    }
  }

  function scheduleCheck() {
    if (checkScheduled) return;
    checkScheduled = true;
    requestAnimationFrame(checkState);
  }

  window.addEventListener("hashchange", scheduleCheck);
  window.addEventListener("popstate", scheduleCheck);

  const observer = new MutationObserver(scheduleCheck);
  function startObserver() {
    if (!document.body) {
      setTimeout(startObserver, 100);
      return;
    }
    resetRouteState();
    lastActiveThreadKey = getActiveSidebarThreadKey();
    syncUnreadDoneKeys();
    ensureAutoplayToggleButton();
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-label", "aria-current", "class"],
    });
    console.info(
      "[t3-personal-mods] Loaded. Smart speech ON. Hotkeys: Cmd+E (brief/stop), Cmd+Shift+E (full), Cmd+; (toggle autoplay).",
    );
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startObserver, { once: true });
  } else {
    startObserver();
  }
})();

// --- Reviewer section (thread info panel, under Lineage) ---
// Per-thread choice of the second-agent reviewer. Saved by the local service to
// ~/.t3/personal/reviewers.json; agents read it with `reviewer-for`.
// Fails quietly: if T3's panel changes and no anchor is found, nothing is drawn
// and agents keep using Auto.
(() => {
  if (window.__t3PersonalReviewerLoaded) return;
  window.__t3PersonalReviewerLoaded = true;

  const SERVICE = "http://127.0.0.1:11435";
  const SECTION_ATTR = "data-t3-personal-reviewer";
  const OPTIONS = [
    { value: "auto", label: "Auto", hint: "headroom pick" },
    { value: "claude-opus-5-6", label: "Claude Opus 5.6" },
    { value: "claude-sonnet-5-6", label: "Claude Sonnet 5.6" },
    { value: "gemini-4-neon", label: "Gemini 4 Neon" },
    { value: "gpt-6.3-astra", label: "Codex gpt-6.3-astra" },
    { value: "gpt-6.1-sol", label: "Codex gpt-6.1-sol" },
    { value: "off", label: "Off", hint: "no review" },
  ];
  const MAX_ERRORS = 8;
  // Copies of T3's own row classes (Dec 2026), used when no row is there to borrow from
  const ROW_CLASS =
    "relative inline-flex shrink-0 cursor-pointer items-center whitespace-nowrap border outline-none h-8 min-w-0 " +
    "rounded-lg border-transparent gap-2.5 px-2.5 text-left text-[13px] font-medium text-foreground/80 w-full " +
    "justify-start bg-transparent shadow-none hover:!bg-black/[0.035] dark:hover:!bg-white/[0.08]";
  const LABEL_CLASS = "[text-box:trim-both_cap_alphabetic] overflow-x-clip overflow-y-visible min-w-0 flex-1 truncate";
  const HINT_CLASS = "shrink-0 text-xs font-normal tabular-nums text-muted-foreground";
  const ICON_CLASS = "size-4 shrink-0 text-muted-foreground";

  function iconClass(tIcon) {
    const cls = tIcon && tIcon.getAttribute("class");
    return cls ? cls.split(/\s+/).filter((c) => c && !c.startsWith("lucide")).join(" ") : ICON_CLASS;
  }

  const stateByThread = new Map(); // threadId -> { choice, source, own, status }
  let errors = 0;
  let stopped = false;
  let lastProbeKey = "";
  let scheduled = false;
  let activeThreadId = null;
  let probeRetryAt = 0;

  function fail(err) {
    errors += 1;
    if (errors === 1 || errors === MAX_ERRORS) console.warn("[t3-personal-mods] Reviewer section:", err);
    if (errors >= MAX_ERRORS) stop();
  }

  function stop() {
    stopped = true;
    try {
      observer.disconnect();
      document.querySelectorAll(`[${SECTION_ATTR}]`).forEach((el) => el.remove());
    } catch {}
  }

  function currentThreadId() {
    // Desktop uses hash routes (t3code://app/#/<env>/<thread>); web uses the path
    const route = location.hash.startsWith("#/") ? location.hash.slice(1).split("?")[0] : location.pathname;
    const segs = route.split("/").filter(Boolean);
    if (segs[0] === "threads") segs.shift();
    if (segs.length < 2) return null;
    let id;
    try {
      id = decodeURIComponent(segs[1]);
    } catch {
      return null;
    }
    return /^(mcp:|thread:|[0-9a-f]{8}-[0-9a-f]{4}-)[A-Za-z0-9:._%-]*$/.test(id) && id.length < 400 ? id : null;
  }

  function sectionOf(el) {
    return el ? el.closest("section") : null;
  }

  // Where to draw: right after Lineage; else before the usage row; else before Context.
  function findAnchor() {
    const lineage =
      document.querySelector("section[data-thread-relationships-panel]") ||
      sectionOf(document.getElementById("thread-details-lineage-heading"));
    if (lineage && lineage.parentElement && lineage.getClientRects().length > 0) {
      return { parent: lineage.parentElement, after: lineage, template: lineage, kind: "lineage" };
    }
    for (const id of ["thread-details-usage-heading", "thread-details-context-heading"]) {
      const sec = sectionOf(document.getElementById(id));
      if (sec && sec.parentElement) return { parent: sec.parentElement, before: sec, template: sec, kind: id };
    }
    return null;
  }

  function svg(paths) {
    const ns = "http://www.w3.org/2000/svg";
    const el = document.createElementNS(ns, "svg");
    for (const [k, v] of Object.entries({
      viewBox: "0 0 24 24", width: "14", height: "14", fill: "none", stroke: "currentColor",
      "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true",
    })) el.setAttribute(k, v);
    el.style.flexShrink = "0";
    for (const d of paths) {
      const p = document.createElementNS(ns, d.startsWith("circle:") ? "circle" : "path");
      if (d.startsWith("circle:")) {
        const [cx, cy, r] = d.slice(7).split(",");
        p.setAttribute("cx", cx); p.setAttribute("cy", cy); p.setAttribute("r", r);
      } else p.setAttribute("d", d);
      el.appendChild(p);
    }
    return el;
  }

  function buildSection(template) {
    const section = document.createElement("section");
    section.setAttribute(SECTION_ATTR, "");
    section.setAttribute("aria-labelledby", "t3-personal-reviewer-heading");
    // Borrow T3's own section/heading classes so spacing and borders match its theme
    section.className = template.className || "";
    const tHead = template.querySelector(":scope > div:first-child");
    const tH3 = template.querySelector(":scope > div:first-child > h3");

    const head = document.createElement("div");
    head.className = (tHead && tHead.className.replace(/\bhidden\b/g, "")) || "";
    if (!tHead) Object.assign(head.style, { display: "flex", alignItems: "center", minHeight: "32px", padding: "0 10px" });
    const h3 = document.createElement("h3");
    h3.id = "t3-personal-reviewer-heading";
    h3.textContent = "Reviewer";
    h3.className = (tH3 && tH3.className) || "";
    if (!tH3) Object.assign(h3.style, { fontSize: "11px", fontWeight: "500", color: "var(--muted-foreground)" });
    head.appendChild(h3);

    const body = document.createElement("div");
    // Borrow the "Previous agents" row look; fall back to today's T3 classes
    const tRow = template.querySelector(":scope > div:last-child > button");
    const tIcon = tRow && tRow.querySelector(":scope > svg");
    const tLabel = tRow && tRow.querySelector(":scope > span");
    const tHint = tRow && tRow.querySelector(":scope > span + span");
    const row = document.createElement("label");
    row.setAttribute("data-reviewer-row", "");
    row.className = (tRow && tRow.className) || ROW_CLASS;
    Object.assign(row.style, { position: "relative", display: "flex", alignItems: "center", width: "100%" });
    const icon = svg([
      "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0",
      "circle:12,12,3",
    ]);
    icon.setAttribute("class", iconClass(tIcon));
    const label = document.createElement("span");
    label.setAttribute("data-reviewer-label", "");
    label.className = (tLabel && tLabel.className) || LABEL_CLASS;
    const hint = document.createElement("span");
    hint.setAttribute("data-reviewer-hint", "");
    hint.className = (tHint && tHint.className) || HINT_CLASS;
    const chevron = svg(["m7 15 5 5 5-5", "m7 9 5-5 5 5"]);
    chevron.setAttribute("class", iconClass(tIcon));

    const select = document.createElement("select");
    select.setAttribute("aria-label", "Reviewer for this thread");
    Object.assign(select.style, {
      position: "absolute", inset: "0", width: "100%", height: "100%", opacity: "0", cursor: "pointer",
      fontSize: "13px", appearance: "none", border: "0", margin: "0",
    });
    for (const opt of OPTIONS) {
      const o = document.createElement("option");
      o.value = opt.value;
      o.textContent = opt.hint ? `${opt.label} (${opt.hint})` : opt.label;
      select.appendChild(o);
    }
    select.addEventListener("change", () => onPick(select.value));
    select.addEventListener("focus", () => (row.style.boxShadow = "inset 0 0 0 2px var(--ring)"));
    select.addEventListener("blur", () => (row.style.boxShadow = ""));

    row.append(icon, label, hint, chevron);
    row.appendChild(select);
    body.appendChild(row);
    section.append(head, body);
    return section;
  }

  function render(section, threadId) {
    const st = stateByThread.get(threadId);
    const label = section.querySelector("[data-reviewer-label]");
    const hint = section.querySelector("[data-reviewer-hint]");
    const select = section.querySelector("select");
    if (!label || !hint || !select) return;
    let text, sub, value, disabled = false;
    if (!st || st.status === "loading") {
      text = "…"; sub = ""; value = "auto"; disabled = true;
    } else if (st.status === "offline") {
      text = "Unavailable"; sub = "service off"; value = "auto"; disabled = true;
    } else {
      const opt = OPTIONS.find((o) => o.value === st.choice) || OPTIONS[0];
      text = opt.label;
      sub = st.saving ? "saving…" : st.source === "parent" ? "from parent" : opt.hint || "";
      value = st.own || (st.source === "parent" ? "" : st.choice);
      disabled = !!st.saving; // one save at a time, so an older reply can't win
    }
    if (label.textContent !== text) label.textContent = text;
    if (hint.textContent !== sub) hint.textContent = sub;
    if (select.disabled !== disabled) select.disabled = disabled;
    if (value && select.value !== value) select.value = value;
    if (!value && select.selectedIndex !== -1) select.selectedIndex = -1;
    section.dataset.thread = threadId;
  }

  const loadSeq = new Map(); // threadId -> latest request number; older replies are dropped

  function okState(data) {
    return { status: "ok", choice: data.choice, source: data.source, own: data.own };
  }

  // Fetch the saved choice. Keeps showing the cached value while refreshing,
  // so revisiting a child after changing its parent shows the new inherited value.
  async function loadState(threadId) {
    const cur = stateByThread.get(threadId);
    if (cur?.saving) return;
    const seq = (loadSeq.get(threadId) || 0) + 1;
    loadSeq.set(threadId, seq);
    if (!cur || cur.status !== "ok") stateByThread.set(threadId, { status: "loading" });
    let next;
    try {
      const resp = await fetch(`${SERVICE}/reviewer?thread=${encodeURIComponent(threadId)}`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      next = okState(await resp.json());
    } catch {
      next = { status: "offline" };
    }
    if (loadSeq.get(threadId) !== seq || stateByThread.get(threadId)?.saving) return;
    stateByThread.set(threadId, next);
    if (next.status === "offline") {
      setTimeout(() => {
        if (stateByThread.get(threadId)?.status === "offline") stateByThread.delete(threadId);
      }, 30000);
    }
    schedule();
  }

  async function onPick(choice) {
    const threadId = currentThreadId();
    const prev = stateByThread.get(threadId);
    if (!threadId || prev?.saving || !OPTIONS.some((o) => o.value === choice)) return;
    loadSeq.set(threadId, (loadSeq.get(threadId) || 0) + 1); // drop any load in flight
    stateByThread.set(threadId, { status: "ok", choice, source: "thread", own: choice, saving: true });
    schedule();
    try {
      const resp = await fetch(`${SERVICE}/reviewer`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({ thread: threadId, choice }),
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      stateByThread.set(threadId, okState(await resp.json()));
      // Children viewed earlier may inherit this; they refresh when opened
      for (const [id, st] of stateByThread) if (id !== threadId && st.source === "parent") stateByThread.delete(id);
    } catch (err) {
      stateByThread.set(threadId, prev && prev.status === "ok" ? { ...prev, saving: false } : { status: "offline" });
      try {
        const toast = document.getElementById("t3-personal-mods-toast");
        if (toast) {
          toast.textContent = "Couldn't save reviewer";
          toast.style.opacity = "1";
          setTimeout(() => (toast.style.opacity = "0"), 1800);
        }
      } catch {}
      console.warn("[t3-personal-mods] Reviewer save failed:", err);
    }
    schedule();
  }

  function probe(found, anchor, threadId) {
    const key = `${found}|${anchor?.kind || ""}|${threadId}`;
    if (key === lastProbeKey || Date.now() < probeRetryAt) return;
    lastProbeKey = key;
    try {
      fetch(`${SERVICE}/reviewer/probe`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: JSON.stringify({
          found, anchor: anchor?.kind || null, threadId, errors, at: new Date().toISOString(),
        }),
      })
        .then((r) => {
          if (!r.ok) throw new Error(String(r.status));
        })
        .catch(() => {
          // Service down: report again on a later change, at most every 30 s
          if (lastProbeKey === key) lastProbeKey = "";
          probeRetryAt = Date.now() + 30000;
        });
    } catch {}
  }

  function ensure() {
    scheduled = false;
    if (stopped) return;
    try {
      const threadId = currentThreadId();
      const anchor = threadId ? findAnchor() : null;
      let section = document.querySelector(`[${SECTION_ATTR}]`);
      if (!threadId || !anchor) {
        if (section) section.remove();
        activeThreadId = null; // re-check the choice next time the panel shows
        probe(false, null, threadId);
        return;
      }
      const placed = section && section.parentElement === anchor.parent &&
        (anchor.after ? section.previousElementSibling === anchor.after : section.nextElementSibling === anchor.before);
      if (!placed) {
        if (section) section.remove();
        section = buildSection(anchor.template);
        if (anchor.after) anchor.after.after(section);
        else anchor.parent.insertBefore(section, anchor.before);
      }
      if (threadId !== activeThreadId || !stateByThread.has(threadId)) {
        activeThreadId = threadId;
        loadState(threadId);
      }
      render(section, threadId);
      probe(true, anchor, threadId);
    } catch (err) {
      fail(err);
    }
  }

  function schedule() {
    if (scheduled || stopped) return;
    scheduled = true;
    setTimeout(ensure, 120);
  }

  const observer = new MutationObserver((mutations) => {
    // Ignore mutations inside our own section to avoid feedback loops
    for (const m of mutations) {
      const t = m.target;
      if (!(t instanceof Element) || !t.closest(`[${SECTION_ATTR}]`)) {
        schedule();
        return;
      }
    }
  });

  function start() {
    try {
      observer.observe(document.body, { childList: true, subtree: true });
      window.addEventListener("popstate", schedule);
      window.addEventListener("hashchange", schedule);
      schedule();
    } catch (err) {
      fail(err);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
