/**
 * Turn a failed Kaman agent run into a clear message and HTTP status, so the
 * admin sees the real reason (credits, login, timeout, …) instead of
 * "No sponsors found" or an empty profile.
 *
 * Messages are built from what Kaman actually returned, so new error texts
 * show up as they are.
 */

import type { AgentRunResult } from "./kamanAgent";

export class AgentRunError extends Error {
  /** HTTP status for our API response (never 401: that would log the user out) */
  readonly status: number;
  /** Short machine-readable reason, e.g. "credits_exhausted" */
  readonly reason: string;

  constructor(message: string, status: number, reason: string) {
    super(message);
    this.name = "AgentRunError";
    this.status = status;
    this.reason = reason;
  }
}

/**
 * Classify a failure text, e.g.
 * "POST /sessions/…/messages failed: 402 credit exhausted: balance -155811 micros".
 * `what` names the feature in the message ("Scraper", "AI Populate").
 */
function classify(what: string, raw: string): AgentRunError {
  const text = raw.trim() || "unknown error";
  const http = text.match(/failed: (\d{3})\s*([\s\S]*)$/);
  const code = http ? Number(http[1]) : null;
  const detail = (http ? http[2] : text).trim() || "no details";

  if (code === 402 || /credit|insufficient (balance|funds)|quota exceeded|payment required/i.test(text)) {
    return new AgentRunError(
      `${what} unavailable: Kaman AI credits exhausted (${detail}). Top up credits on the Kaman platform and try again.`,
      402,
      "credits_exhausted",
    );
  }
  if (code === 401 || /unauthori[sz]ed|invalid token|token expired|jwt expired/i.test(text)) {
    return new AgentRunError(
      `${what} unavailable: Kaman rejected the login (${detail}). Log out and log in again.`,
      502,
      "kaman_auth",
    );
  }
  if (code === 403 || /forbidden|not allowed|permission/i.test(text)) {
    return new AgentRunError(
      `${what} unavailable: this account is not allowed to run the Kaman agent (${detail}).`,
      502,
      "kaman_forbidden",
    );
  }
  if (code === 404) {
    return new AgentRunError(
      `${what} unavailable: the Kaman agent or session was not found (${detail}). Check the agent id setting.`,
      502,
      "agent_not_found",
    );
  }
  if (code === 429 || /rate limit|too many requests/i.test(text)) {
    return new AgentRunError(
      `${what} busy: Kaman is rate-limiting requests (${detail}). Try again in a few minutes.`,
      503,
      "rate_limited",
    );
  }
  if (code !== null && code >= 500) {
    return new AgentRunError(
      `${what} unavailable: the Kaman platform returned an error (${code} ${detail}). Try again later.`,
      502,
      "kaman_server_error",
    );
  }
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network/i.test(text)) {
    return new AgentRunError(
      `${what} unavailable: could not reach the Kaman platform (${detail}).`,
      503,
      "kaman_unreachable",
    );
  }
  if (/^timeout after/i.test(text)) {
    return new AgentRunError(
      `${what} timed out: the agent did not finish in time (${detail}). The page may be slow or very large; try again.`,
      504,
      "timeout",
    );
  }
  if (/No Kaman token|KAMAN_API_KEY/i.test(text)) {
    return new AgentRunError(
      `${what} unavailable: no Kaman token or KAMAN_API_KEY is configured.`,
      500,
      "kaman_not_configured",
    );
  }
  if (code !== null) {
    return new AgentRunError(
      `${what} failed: Kaman returned ${code} (${detail}).`,
      502,
      "kaman_error",
    );
  }
  return new AgentRunError(`${what} failed: ${detail}`, 502, "agent_error");
}

/** An exception thrown by runAgentWithUiTool (HTTP failure, missing token, …). */
export function agentErrorFromException(what: string, error: unknown): AgentRunError {
  if (error instanceof AgentRunError) return error;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return classify(what, message);
}

/**
 * A run that ended without calling the result tool: use the run's own error
 * (timeout, stream or agent error) if there is one, else say no result came back.
 */
export function agentErrorFromResult(what: string, result: AgentRunResult<unknown>): AgentRunError {
  if (result.error) return classify(what, result.error);
  const said = result.text.replace(/\s+/g, " ").trim().slice(0, 200);
  return new AgentRunError(
    `${what} failed: the agent finished without returning results${said ? ` (agent said: "${said}")` : ""}.`,
    502,
    "no_result",
  );
}
