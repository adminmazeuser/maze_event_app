import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { KamanApp } from "@yoctotta/kaman-sdk/app";
import { getCachedKamanUser, getToken } from "./auth";
import { isAdminRole } from "./roleUtils";
import { KamanApiError, kamanForUser } from "./kamanSdk";
import { KdlConflictError, KdlValidationError } from "./kdlTypes";

/**
 * Wrapper for the /api/kdl management routes.
 *
 * Every request needs a signed-in user (401) with the Admin or Client
 * Administrator role (403). The handler then gets a Kaman client that acts
 * as that user, so Kaman still decides what they may read, change or create
 * (table grants, row-level security, column masks): the app never swaps in
 * its own API key here.
 *
 * Responses: `{ data }` on success, `{ error, code }` otherwise.
 */

type KdlHandler = (ctx: { req: NextRequest; kaman: KamanApp }) => Promise<unknown>;

export function kdlRoute(label: string, handler: KdlHandler, successStatus = 200) {
  return async (req: NextRequest): Promise<NextResponse> => {
    try {
      const token = await getToken();
      if (!token) return errorJson(401, "Authentication required", "unauthenticated");

      const user = await getCachedKamanUser(token);
      if (!user) return errorJson(401, "Your session has expired. Sign in again.", "unauthenticated");
      if (!isAdminRole(user.roles as unknown as Parameters<typeof isAdminRole>[0])) {
        return errorJson(403, "Data lake management is for administrators", "forbidden");
      }

      const data = await handler({ req, kaman: kamanForUser(token) });
      return NextResponse.json({ data }, { status: successStatus });
    } catch (error) {
      return kdlErrorResponse(label, error);
    }
  };
}

/** The JSON body as an object, or a 400. */
export async function readJsonBody(req: NextRequest): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new KdlValidationError("Request body must be JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new KdlValidationError("Request body must be a JSON object");
  }
  return body as Record<string, unknown>;
}

function errorJson(status: number, error: string, code: string): NextResponse {
  return NextResponse.json({ error, code }, { status });
}

/**
 * Engine errors keep their meaning: its 4xx message explains what to fix
 * (bad column, table exists, not allowed), so it is passed on. An engine
 * 5xx becomes 502 with the engine's message: these routes are admin-only,
 * and some engine defects can only be understood from it (e.g. an UPDATE
 * that sets a column added after the table was created fails with a 500).
 */
const SQL_PLANNING_ERROR = /Schema error|Error during planning|SQL error|ParserError|syntax error/i;

function kdlErrorResponse(label: string, error: unknown): NextResponse {
  if (error instanceof KdlValidationError) {
    return errorJson(400, error.message, "invalid_request");
  }
  if (error instanceof KdlConflictError) {
    return errorJson(409, error.message, "conflict");
  }

  if (error instanceof KamanApiError) {
    const { status, code, message } = error;
    if (status === 401) return errorJson(401, "Kaman did not accept your session. Sign in again.", code);
    if (status === 403) return errorJson(403, message || "Kaman does not allow you to do this", code);
    if (status === 404) return errorJson(404, message || "Not found", code);
    if (status === 409) return errorJson(409, message || "Conflict", code);
    if (status >= 400 && status < 500) return errorJson(400, message || "Kaman refused the request", code);
    // The engine reports SQL it cannot plan (unknown column, syntax) as a
    // 500. That is the caller's query, so say so with a 400.
    if (SQL_PLANNING_ERROR.test(message)) return errorJson(400, `Query error: ${message}`, "invalid_query");
    console.error(`[KDL ${label}] Kaman ${status} ${code}:`, message);
    return errorJson(502, `The data lake failed: ${message || `HTTP ${status}`}`, code);
  }

  console.error(`[KDL ${label}] Error:`, error);
  return errorJson(500, "Something went wrong talking to the data lake", "internal_error");
}
