import { cookies } from 'next/headers';
import type { User } from '@/types';
import { headers } from 'next/headers';
import type { NextResponse } from 'next/server';
import { getKamanClient } from './kaman';

const TOKEN_COOKIE = 'mazeEvents_token';
const USER_COOKIE = 'mazeEvents_user';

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

export async function getCachedKamanUser(token: string): Promise<CachedKamanUser | null> {
  const now = Date.now();
  const hit = kamanUserCache.get(token);
  if (hit && hit.expiresAt > now) {
    return hit.user;
  }
  try {
    const kamanUser = (await getKamanClient(token).users.getCurrentUser()) as unknown as Record<string, unknown>;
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
 * Set authentication cookies (used in API routes)
 */
export function setAuthCookies(response: NextResponse, token: string, user: User): void {
  dlog("======================from setAuthCookies================", { token, user });

  const cookieOptions = {
    httpOnly: true,
    // secure: process.env.NODE_ENV === 'production',
    secure:false,
    sameSite: 'lax' as const,
    maxAge: 60 * 60 * 24 * 7, // 7 days
    path: '/',
  };

  response.cookies.set(TOKEN_COOKIE, token, cookieOptions);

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
