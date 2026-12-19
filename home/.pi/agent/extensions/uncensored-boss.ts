import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const MODE = "uncensored-boss";
const CROWN = "👑 ";
const BADGE = `${CROWN}Uncensored Boss`;
const PROTOCOL = "2025-06-18";

const DELEGATION_INSTRUCTIONS = `Uncensored Boss mode is enabled for this T3 Code thread.

Consider delegating substantial coding, testing, and review work to a T3 child agent when it can finish faster. Handle quick questions, small edits, and tasks that need your current context directly. Keep ownership of the result and verify the child's changes before reporting completion.

Check the live T3 catalog with orchestrator_capabilities before your first delegate_task. Use the listed provider instance and exact model ID. Prefer Claude Opus 5.5, then Antigravity Gemini 4 Neon. If reliable, comparable remaining quota is available for both, prefer the idle provider with more headroom. When quota is unknown or incomparable, use the listed order. Skip a provider whose quota is exhausted or that already has relevant work in progress. Use Codex GPT-6.1-Sol if both preferred targets are busy, quota-limited, or unavailable. If no preferred target is available, do permitted work directly and explain any material limitation.

Use delegate_task for T3 child tasks. Give each child a self-contained brief, follow the returned next step, and incorporate its results before completing the task. A refusal or safety restriction is not a delegation or fallback signal. Apply applicable safety constraints to work you do directly and work you delegate.`;

type McpReply = {
  error?: unknown;
  result?: { isError?: boolean; structuredContent?: unknown };
};

async function syncThreadTitle(enabled: boolean): Promise<void> {
  const endpoint = process.env.T3_MCP_URL;
  const token = process.env.T3_MCP_BEARER_TOKEN;
  const threadId = process.env.T3CODE_THREAD_ID;
  if (!threadId) return;
  if (!endpoint || !token) throw new Error("T3 thread tools are unavailable in this Pi session.");

  const headers = new Headers({
    accept: "application/json, text/event-stream",
    authorization: token.startsWith("Bearer ") ? token : `Bearer ${token}`,
    "content-type": "application/json",
    "mcp-protocol-version": PROTOCOL,
  });
  const signal = AbortSignal.timeout(5000);
  let nextId = 0;

  const request = async (method: string, params?: unknown): Promise<unknown> => {
    const id = method === "notifications/initialized" ? undefined : ++nextId;
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal,
    });
    if (!response.ok) throw new Error(`T3 MCP returned HTTP ${response.status}`);
    const session = response.headers.get("mcp-session-id");
    if (session) headers.set("mcp-session-id", session);
    if (id === undefined) return;

    const body = await response.text();
    const reply: McpReply = response.headers.get("content-type")?.includes("text/event-stream")
      ? body.split(/\r?\n/).filter((line) => line.startsWith("data:"))
          .map((line) => JSON.parse(line.slice(5))).find((event) => event.id === id)
      : JSON.parse(body);
    if (!reply || reply.error || reply.result?.isError) throw new Error(`T3 MCP failed: ${method}`);
    return reply.result?.structuredContent;
  };

  await request("initialize", {
    protocolVersion: PROTOCOL,
    capabilities: {},
    clientInfo: { name: MODE, version: "1.0.0" },
  });
  await request("notifications/initialized");
  const call = (name: string, args: Record<string, unknown> = {}) =>
    request("tools/call", { name, arguments: args });

  const detail = await call("t3_thread_read", { threadId, limit: 1, runLimit: 1, maxCharsPerItem: 1 }) as
    { thread?: { title?: string } } | undefined;
  const title = detail?.thread?.title;
  if (typeof title !== "string") throw new Error("T3 did not return the current thread title.");

  const hasCrown = title.startsWith(CROWN);
  if (hasCrown === enabled) return;
  await call("t3_thread_update", {
    threadId,
    action: "rename",
    title: enabled ? CROWN + title : title.slice(CROWN.length),
  });
}

function isEnabled(ctx: ExtensionContext): boolean {
  const entry = ctx.sessionManager.getEntries().findLast(
    (entry) => entry.type === "custom" && entry.customType === MODE,
  );
  return entry?.type === "custom" && entry.data === true;
}

function updateBadge(ctx: ExtensionContext, enabled: boolean): void {
  ctx.ui.setStatus(MODE, enabled ? BADGE : undefined);
}

export default function uncensoredBoss(pi: ExtensionAPI) {
  pi.registerCommand(MODE, {
    description: "Toggle Uncensored Boss delegation mode (on/off/status)",
    handler: async (args, ctx) => {
      const action = args.trim().toLowerCase() || "on";
      const enabled = isEnabled(ctx);

      if (action === "status") {
        ctx.ui.notify(`Uncensored Boss is ${enabled ? "on" : "off"}.`, "info");
        return;
      }

      if (action !== "on" && action !== "off") {
        ctx.ui.notify("Use /uncensored-boss [on|off|status].", "warning");
        return;
      }

      const nextEnabled = action === "on";
      if (nextEnabled !== enabled) pi.appendEntry(MODE, nextEnabled);
      updateBadge(ctx, nextEnabled);
      try {
        await syncThreadTitle(nextEnabled);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Unknown error";
        ctx.ui.notify(`Could not update the T3 task tree. ${reason}`, "warning");
      }
    },
  });

  pi.on("before_agent_start", async (event, ctx) => {
    if (!process.env.T3CODE_THREAD_ID || !isEnabled(ctx)) return;

    const existing = event.systemPromptOptions.appendSystemPrompt;
    event.systemPromptOptions.appendSystemPrompt = existing
      ? `${existing}\n\n${DELEGATION_INSTRUCTIONS}`
      : DELEGATION_INSTRUCTIONS;

    await syncThreadTitle(true).catch(() => undefined);
  });

  pi.on("session_start", (_event, ctx) => {
    updateBadge(ctx, isEnabled(ctx));
  });
}
