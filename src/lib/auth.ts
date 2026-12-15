import { cookies } from 'next/headers';
import type { User } from '@/types';
import { headers } from 'next/headers';
import type { NextResponse } from 'next/server';
import { getKamanClient } from './kaman';
import { REFRESH_COOKIE, TOKEN_COOKIE, USER_COOKIE, authCookieOptions } from './authTokens';

// In-memory cache for the Kaman user lookup so that we don't hit
// users.getCurrentUser() on every API request. Token strings are opaque
// identifiers; we cache them in-process with a short TTL.
type CachedKamanUser = {
  id: string | number;
  email: string;
  name: string;
  username?: string;
  roles: Array<{ name: string } & Record<string, unknown>>;
  clientId?: unknown;
  organizationId?: unknown;
};
const KAMAN_USER_TTL_MS = 60_000;
const kamanUserCache = new Map<string, { user: CachedKamanUser; expiresAt: number }>();

// The new API uses role keys; map them to the role names the app checks for.
const ROLE_NAME_MAP: Record<string, string> = {
  client_administrator: 'Client Administrator',
  client_admin: 'Client Administrator',
  admin: 'Admin',
  member: 'Subscriber',
  subscriber: 'Subscriber',
};

/**
 * Read user details from the JWT payload.
 * NOTE: this only decodes the token, it does not verify the signature.
 * Returns null if the token can't be decoded, has no `sub`, or is expired.
 */
function userFromToken(token: string): CachedKamanUser | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const payload = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as Record<string, unknown>;
    if (!payload.sub) return null;
    if (typeof payload.exp === 'number' && payload.exp * 1000 < Date.now()) return null;

    const role = typeof payload.role === 'string' ? payload.role : '';
    const roleName = ROLE_NAME_MAP[role] || role;

    return {
      id: payload.sub as string,
      email: (payload.email as string) ?? '',
      name:
        (payload.displayName as string) ||
        (payload.username as string) ||
        ((payload.email as string) ?? '').split('@')[0],
      username: payload.username as string | undefined,
      roles: roleName ? [{ id: role, name: roleName }] : [],
      clientId: payload.clientId,
      organizationId: payload.organizationId,
    };
  } catch {
    return null;
  }
}

export async function getCachedKamanUser(token: string): Promise<CachedKamanUser | null> {
  console.log("======================getCachedKamanUser token======================")
  console.log(token)
  console.log("======================getCachedKamanUser token======================")

  const now = Date.now();
  const hit = kamanUserCache.get(token);

  console.log("======================getCachedKamanUser hit======================")
  console.log(hit)
  console.log("======================getCachedKamanUser hit======================")
  if (hit && hit.expiresAt > now) {
    return hit.user;
  }

  // Tokens from /api/v1/auth/token carry the user details in the JWT payload.
  const fromToken = userFromToken(token);
  console.log("======================getCachedKamanUser fromToken======================")
  console.log(fromToken)
  console.log("======================getCachedKamanUser fromToken======================")
  if (fromToken) {
    kamanUserCache.set(token, { user: fromToken, expiresAt: now + KAMAN_USER_TTL_MS });
    return fromToken;
  }

  try {
    const kamanUser = (await getKamanClient(token).users.getCurrentUser()) as unknown as Record<string, unknown>;
    console.log("================kamanUser from auth==================")
    console.log(kamanUser)
    console.log("================kamanUser from auth==================")
    // The old userinfo endpoint now returns Kaman's HTML page instead of a
    // user. Don't treat (or cache) that as a user.
    const fallbackId = kamanUser && typeof kamanUser === 'object' ? (kamanUser.id ?? kamanUser.sub) : undefined;
    if (typeof fallbackId !== 'string' && typeof fallbackId !== 'number') {
      return null;
    }

    const user: CachedKamanUser = {
      id: (kamanUser.id ?? kamanUser.sub) as string | number,
      email: (kamanUser.email as string) ?? '',
      name:
        (kamanUser.name as string) ||
        (kamanUser.username as string) ||
        (kamanUser.firstName as string) ||
        '',
      username: kamanUser.username as string | undefined,
      roles: Array.isArray(kamanUser.roles)
        ? (kamanUser.roles as CachedKamanUser['roles'])
        : [],
      clientId: kamanUser.clientId,
      organizationId: kamanUser.organizationId,
    };
    kamanUserCache.set(token, { user, expiresAt: now + KAMAN_USER_TTL_MS });
    return user;
  } catch (e) {
    if (process.env.DEBUG === 'true') console.error('getCachedKamanUser failed:', e);
    return null;
  }
}

export function invalidateKamanUserCache(token?: string) {
  if (token) kamanUserCache.delete(token);
  else kamanUserCache.clear();
}

const DEBUG = process.env.DEBUG === 'true';
export function dlog(...args: unknown[]) {
  if (DEBUG) console.log(...args);
}
interface UserData {
  id: string;
  email: string;
  name: string;
  roles: Array<{
    id: number;
    name: string;
    clientId: number;
    role_resources?: Array<{
      resource: string;
      permission_level: number;
      all: boolean;
    }>;
  }>;
  companyId: string;
  companyName: string;
}

export async function getToken() {
  // 1. Try cookie first
  const cookieStore = await cookies();

  const cookieToken =
    cookieStore.get('mazeEvents_token')?.value;


  if (cookieToken) {
    return cookieToken;
  }

  // 2. Try Authorization header
  const headerStore = await headers();

  const authHeader = headerStore.get('authorization');

  if (authHeader?.startsWith('Bearer ')) {
    return authHeader.split(' ')[1];
  }

  return null;
}

/**
 * Get the current user from cookies (server-side)
 */
export async function getCurrentUser(): Promise<User | null> {
  const cookieStore = await cookies();
  const userJson = cookieStore.get(USER_COOKIE)?.value;
  dlog("=============userJson==============", userJson);

  if (!userJson) {
    return null;
  }

  try {
    return JSON.parse(userJson) as User;
  } catch {
    return null;
  }
}

/**
 * Check if the current request is authenticated (server-side)
 */
export async function isAuthenticated(): Promise<boolean> {
  const token = await getToken();
  dlog("=============isAuthenticated token==============", token);
  return !!token;
}

/**
 * Set authentication cookies (used in API routes).
 * With a refresh token, src/proxy.ts renews the access token before it
 * expires, and the cookies last as long as the refresh token.
 */
export function setAuthCookies(
  response: NextResponse,
  token: string,
  user: User,
  refreshToken?: string,
): void {
  dlog("======================from setAuthCookies================", { token, user });

  const cookieOptions = authCookieOptions(refreshToken);

  response.cookies.set(TOKEN_COOKIE, token, cookieOptions);
  if (refreshToken) {
    response.cookies.set(REFRESH_COOKIE, refreshToken, cookieOptions);
  } else {
    response.cookies.delete(REFRESH_COOKIE);
  }

  // Strip role_resources to keep the cookie under the 4KB browser limit
  const cookieUser = {
    ...user,
    roles: user.roles?.map((r) => ({ id: r.id, name: r.name, clientId: r.clientId })) ?? [],
  };
  response.cookies.set(USER_COOKIE, JSON.stringify(cookieUser), {
    ...cookieOptions,
    httpOnly: false,
  });
}

/**
 * Clear authentication cookies (used in API routes)
 */
export function clearAuthCookies(response: NextResponse): void {
  response.cookies.delete(TOKEN_COOKIE);
  response.cookies.delete(USER_COOKIE);
  response.cookies.delete(REFRESH_COOKIE);
  invalidateKamanUserCache();
}

export function getUserDataFromCookie(): UserData | null {
  if (typeof document === "undefined") return null;

  const cookies = document.cookie.split("; ");
  const userCookie = cookies.find((c) => c.startsWith("mazeEvents_user="));

  if (!userCookie) return null;

  try {
    const decoded = decodeURIComponent(userCookie.split("=")[1]);
    return JSON.parse(decoded) as UserData;
  } catch {
    return null;
  }
}
