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
  const OLLAMA_ENABLED = true;
  const OLLAMA_URL = "http://127.0.0.1:11434/api/generate";
  const OLLAMA_MODEL = "qwen2.5:7b";
  const OLLAMA_TIMEOUT_MS = 9000; // Covers cold model load; warm calls finish in ~0.7-1.2s
  const OLLAMA_MIN_CHARS = 120; // Ultra-short plain replies speak directly with 0ms delay
  const SMART_SHORT_THRESHOLD = 320; // Fallback filter threshold if Ollama is unavailable
  const SMART_OPENING_LIMIT = 280;
  const SMART_TOTAL_LIMIT = 440;

  const SPOKEN_REWRITE_SYSTEM = `Summarize this coding agent's message into a very brief, natural spoken English status update for a busy developer.

Strict rules:
- Maximum 2 short sentences (3 ONLY if there is an important caveat, suggestion, or action needed from the user).
- State ONLY: (1) the high-level goal/outcome of what was done, (2) whether checks/push succeeded or failed, and (3) any suggestion or action that needs the user's attention.
- DO NOT list sub-items, bullet points, individual UI labels (like eyebrow, intro, card body, placeholder, headings), quotes, before/after text, translations, file names, line numbers, or technical details. Summarize the whole change at one level higher.
- Strictly English only—never quote, pronounce, or translate non-English text.
- If nothing needs the user's attention, do NOT say "ready for review", "let me know", or ask a question.
- Never start with "Sure", "Okay", "Alright", or "Here's". Output ONLY the spoken sentences.

Example 1 input:
Updated /signup and /login copy in ro and en to stay generic across all clinic types: Eyebrow "X" / "Y" (replaced "Z"), Intro "...", Card body "...", Placeholder "...", Step 3 heading "...". All app tests (61/61), lint, and typecheck passed; pushed to PR #17.
Example 1 output:
I updated the signup and login copy so it stays generic across all clinic types. All 61 tests, lint, and typecheck passed, and the changes are pushed to PR 17.

Example 2 input:
Migrated the Stripe webhook handler and updated 4 unit tests. All 38 tests pass. I recommend rotating the staging webhook secret before merging. Ready for you to approve merging PR #42?
Example 2 output:
I migrated the Stripe webhook handler and all 38 tests pass. I recommend rotating the staging webhook secret before merging, and PR 42 is ready for your approval.`;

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
    return /^(?:[-•*–—]|\d+[.)])\s+/.test(line);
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
    if (t.length > OLLAMA_MIN_CHARS) return true;
    // Also rewrite short replies if they contain awkward technical punctuation/paths/symbols
    return /https?:\/\/|\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+|[⌘⌥⇧→—]|^\s*[-•*]\s/m.test(t);
  }

  async function rewriteWithOllama(origFetch, raw) {
    if (!OLLAMA_ENABLED) return null;
    if (/^This is T3 Code\./i.test(raw.trim())) return null;
    if (!needsSpokenRewrite(raw)) return null;

    const cleanedInput = cleanForSpeech(raw);
    if (!cleanedInput) return null;

    const cached = rewriteCache.get(cleanedInput);
    if (cached) return cached;

    // Cap extreme messages so prompt prefill stays instant (<100ms on M1 Max)
    const bounded =
      cleanedInput.length > 4200
        ? `${cleanedInput.slice(0, 3200)}\n...\n${cleanedInput.slice(-900)}`
        : cleanedInput;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), OLLAMA_TIMEOUT_MS);
    const t0 = performance.now();
    try {
      // Use text/plain so Chromium sends a CORS simple POST with zero OPTIONS preflight
      const resp = await origFetch(OLLAMA_URL, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        signal: controller.signal,
        body: JSON.stringify({
          model: OLLAMA_MODEL,
          system: SPOKEN_REWRITE_SYSTEM,
          prompt: bounded,
          stream: false,
          keep_alive: "30m",
          options: {
            temperature: 0.15,
            num_ctx: 4096,
            num_predict: 95,
          },
        }),
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      let spoken = typeof data?.response === "string" ? data.response.trim() : "";
      // Strip accidental filler lead-ins, surrounding quotes, or markdown emphasis
      spoken = spoken
        .replace(/^["“']+|["”']+$/g, "")
        .replace(/^(?:Sure|Okay|Alright|Here'?s[^:]*:)[,!\s]+/i, "")
        .replace(/\*\*([^*]+)\*\*/g, "$1")
        .replace(/`([^`]+)`/g, "$1")
        .replace(/\s+/g, " ")
        .trim();
      // Drop hallucinated generic closing filler if the original reply asked nothing
      if (!raw.includes("?")) {
        spoken = spoken
          .replace(
            /\s+(?:Is there anything else|Anything else|Let me know if you need anything|Ready for (?:your )?review)[^.?!]*[.?!]?\s*$/i,
            "",
          )
          .trim();
      }
      // If generation hit token cap mid-sentence, trim cleanly back to the last full sentence
      if (spoken && !/[.!?…]$/.test(spoken)) {
        const lastEnd = Math.max(spoken.lastIndexOf("."), spoken.lastIndexOf("!"), spoken.lastIndexOf("?"));
        if (lastEnd > 40) spoken = spoken.slice(0, lastEnd + 1).trim();
      }
      if (!spoken || spoken.length < 10) return null;

      if (rewriteCache.size >= 30) {
        const oldestKey = rewriteCache.keys().next().value;
        rewriteCache.delete(oldestKey);
      }
      rewriteCache.set(cleanedInput, spoken);
      const ms = Math.round(performance.now() - t0);
      console.info(
        `[t3-personal-mods] Spoken rewrite (${OLLAMA_MODEL}, ${ms}ms): ${raw.length} -> ${spoken.length} chars`,
      );
      return spoken;
    } catch (err) {
      console.warn("[t3-personal-mods] Ollama rewrite skipped, using instant filter:", err);
      return null;
    } finally {
      clearTimeout(timer);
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
                const aiSpoken = await rewriteWithOllama(origFetch, payload.text);
                const rewritten = aiSpoken || smartSpeechText(payload.text);
                if (rewritten && rewritten !== payload.text) {
                  window.__t3LastSpoken = {
                    raw: payload.text,
                    spoken: rewritten,
                    source: aiSpoken ? OLLAMA_MODEL : "instant-filter",
                    at: new Date().toISOString(),
                  };
                  payload.text = rewritten;
                  const newBody = JSON.stringify(payload);
                  console.info(
                    `[t3-personal-mods] Speaking (${aiSpoken ? OLLAMA_MODEL : "fallback"}, ${beforeLen} -> ${rewritten.length} chars): ${rewritten}`,
                  );

                  if (input instanceof Request && (!init || init.body == null)) {
                    const headers = new Headers(input.headers);
                    headers.delete("content-length");
                    const nextReq = new Request(input, { body: newBody, headers });
                    return origFetch(nextReq);
                  } else {
                    const headers = new Headers(
                      init?.headers || (input instanceof Request ? input.headers : undefined),
                    );
                    headers.delete("content-length");
                    return origFetch(input, { ...init, headers, body: newBody });
                  }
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

  // Silently pre-warm Ollama in the background so the first reply rewrites in <1s
  if (OLLAMA_ENABLED && typeof window.fetch === "function") {
    fetch(OLLAMA_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        prompt: "",
        keep_alive: "30m",
        options: { num_ctx: 4096 },
      }),
    }).catch(() => {});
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
