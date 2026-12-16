/**
 * Run a Kaman agent through the v1 sessions API and collect the result of a
 * uiTool it calls.
 *
 * The old SDK call (kaman.chat.sendMessage → /api/agent/newchat) no longer
 * exists. The v1 flow is:
 *   1. GET  /api/v1/auth/me                       → userId for the token
 *   2. POST /api/v1/sessions                      → session linked to the agent
 *   3. POST /api/v1/sessions/{id}/messages        → save the prompt + uiTools
 *   4. GET  /api/v1/sessions/{id}/stream          → SSE; opening it runs the agent
 *   5. POST /api/v1/sessions/{id}/interrupts/resume → approve our uiTool
 *      (the agent asks before running "write" tools)
 *   6. POST /api/v1/sessions/{id}/tool-result     → answer the client_tool_call
 */

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;

export interface AgentUiTool {
  name: string;
  description: string;
  /** JSON Schema of the tool's arguments */
  inputSchema: Record<string, unknown>;
  timeoutMs?: number;
}

export interface AgentRunResult<T> {
  /** Arguments the agent passed to the uiTool, or null if it never called it */
  toolArgs: T | null;
  /** The agent's text reply */
  text: string;
  sessionId: string | null;
  /**
   * Why the run ended without a normal finish (timeout, stream failure, or
   * an error event from the agent), or null. HTTP failures before the stream
   * starts (e.g. 402 credit exhausted) are thrown instead.
   */
  error: string | null;
}

function baseUrl(): string {
  const rawBaseUrl = process.env.KAMAN_API_URL;
  const url =
    rawBaseUrl && /^https?:\/\//i.test(rawBaseUrl) ? rawBaseUrl : "https://app32.kaman.ai";
  return `${url.replace(/\/$/, "")}/api/v1`;
}

async function apiCall(
  token: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<any> {
  const res = await fetch(`${baseUrl()}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = text;
  }
  if (!res.ok) {
    throw new Error(
      `${method} ${path} failed: ${res.status} ${data?.error || data?.message || res.statusText}`,
    );
  }
  return data;
}

export async function runAgentWithUiTool<T = Record<string, unknown>>(options: {
  /** User token; falls back to KAMAN_API_KEY */
  token?: string | null;
  agentId: string;
  prompt: string;
  uiTool: AgentUiTool;
  /** Session name shown in Kaman */
  sessionName?: string;
  /** Message sent back to the agent after the uiTool call */
  toolResultMessage?: (args: T) => string;
  timeoutMs?: number;
  /** Log prefix */
  label?: string;
}): Promise<AgentRunResult<T>> {
  const label = options.label || "[Agent]";
  const token = options.token || process.env.KAMAN_API_KEY;
  if (!token) throw new Error("No Kaman token or KAMAN_API_KEY available");

  const result: AgentRunResult<T> = { toolArgs: null, text: "", sessionId: null, error: null };

  // 1–3. user, session, prompt
  const me = await apiCall(token, "GET", "/auth/me");
  const userId: string = me?.user?.id;
  if (!userId) throw new Error("Could not resolve the Kaman user for this token");

  const session = await apiCall(token, "POST", "/sessions", {
    userId,
    name: options.sessionName || `${options.uiTool.name}-${Date.now()}`,
    agentId: options.agentId,
  });
  const sessionId: string = session.id;
  result.sessionId = sessionId;
  console.log(`${label} Session ${sessionId} created for agent ${options.agentId}`);

  await apiCall(token, "POST", `/sessions/${sessionId}/messages`, {
    userId,
    role: "user",
    content: options.prompt,
    uiTools: [options.uiTool],
  });

  // 4. stream: opening it runs the agent
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let finished = false;

  try {
    const res = await fetch(`${baseUrl()}/sessions/${sessionId}/stream`, {
      headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
      signal: controller.signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`Stream failed: ${res.status} ${res.statusText}`);
    }

    const decoder = new TextDecoder();
    const answered = new Set<string>();
    let buffer = "";

    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, "\n");

      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const raw = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (!raw.trim() || raw.startsWith(":")) continue; // keep-alive

        const event = raw.match(/^event: ?(.*)$/m)?.[1]?.trim();
        const dataText = raw
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.replace(/^data: ?/, ""))
          .join("\n");
        let data: any = null;
        try {
          data = dataText ? JSON.parse(dataText) : null;
        } catch {
          data = null;
        }

        switch (event) {
          case "data":
            if (typeof data?.content === "string") result.text += data.content;
            break;

          case "tool":
            console.log(`${label} Tool call: ${data?.name}`);
            break;

          case "tool_progress":
            if (data?.status === "failed") {
              console.warn(`${label} Tool ${data?.toolName} failed: ${data?.error}`);
            }
            break;

          // 5. the agent asks before running "write" tools; approve only our uiTool
          case "interrupt":
            for (const interrupt of data?.interrupts || []) {
              const value = interrupt?.value || {};
              if (value.type !== "tool_confirmation") {
                console.warn(`${label} Unhandled interrupt: ${value.type}`);
                continue;
              }
              const allow = value.toolName === options.uiTool.name;
              if (!allow) {
                console.warn(`${label} Denying confirmation for tool "${value.toolName}"`);
              }
              await apiCall(token, "POST", `/sessions/${sessionId}/interrupts/resume`, {
                interruptId: value.interruptId,
                allow,
                scope: "session",
              }).catch((error) => console.error(`${label} Resume failed:`, error.message));
            }
            break;

          // 6. our uiTool is being called: answer with THIS frame's toolCallId
          case "client_tool_call":
            if (data?.name === options.uiTool.name && !answered.has(data.toolCallId)) {
              answered.add(data.toolCallId);
              result.toolArgs = (data.arguments ?? null) as T | null;
              const message = options.toolResultMessage
                ? options.toolResultMessage(data.arguments as T)
                : "Received";
              await apiCall(token, "POST", `/sessions/${sessionId}/tool-result`, {
                toolCallId: data.toolCallId,
                content: JSON.stringify({ success: true, message }),
              }).catch((error) => console.error(`${label} Tool result failed:`, error.message));
            }
            break;

          case "error":
            console.error(`${label} Agent error:`, dataText);
            result.error = `agent error: ${data?.error || data?.message || dataText}`;
            finished = true;
            break;

          case "stopped":
            finished = true;
            break;
        }

        if (finished) break;
      }
      if (finished) break;
    }
  } catch (error: any) {
    if (error?.name === "AbortError") {
      console.warn(`${label} Timed out; stopping session ${sessionId}`);
      result.error = `timeout after ${Math.round((options.timeoutMs ?? DEFAULT_TIMEOUT_MS) / 1000)}s`;
    } else {
      console.error(`${label} Stream error:`, error?.message);
      result.error = `stream error: ${error?.message || "unknown"}`;
    }
  } finally {
    clearTimeout(timer);
    controller.abort();
    if (!finished) {
      // Don't leave the agent running in the background
      await apiCall(token, "POST", `/sessions/${sessionId}/stop`, {}).catch(() => {});
    }
  }

  console.log(
    `${label} Session ${sessionId} done | toolCalled=${result.toolArgs !== null} | textLength=${result.text.length}`,
  );
  return result;
}
