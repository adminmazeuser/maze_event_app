import { NextResponse } from "next/server";
import { getToken, getCachedKamanUser } from "./auth";
import { isAdminRole } from "./roleUtils";

export type AdminCheck = { ok: true; token: string } | { ok: false; response: NextResponse };

/**
 * For admin-only API routes: the request must carry a valid token whose user
 * has the Admin or Client Administrator role.
 */
export async function requireAdmin(): Promise<AdminCheck> {
  const token = await getToken();
  if (!token) {
    return { ok: false, response: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
  }
  const user = await getCachedKamanUser(token);
  if (!user) {
    return { ok: false, response: NextResponse.json({ error: "Authentication required" }, { status: 401 }) };
  }
  if (!isAdminRole(user.roles as { id: number; name: string }[])) {
    return { ok: false, response: NextResponse.json({ error: "Admin access required" }, { status: 403 }) };
  }
  return { ok: true, token };
}
