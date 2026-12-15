/**
 * Kaman login tokens: cookie names, expiry, and refresh.
 *
 * Kaman's /api/v1/auth/token returns a short-lived access token and a
 * long-lived refresh token. The access token is what every API call sends;
 * when it is about to expire, src/proxy.ts swaps the refresh token for a new
 * pair at /api/v1/auth/refresh, so the user stays logged in until the refresh
 * token itself expires.
 *
 * Kept free of next/headers and DB imports so the proxy can use it.
 */

export const TOKEN_COOKIE = 'mazeEvents_token';
export const USER_COOKIE = 'mazeEvents_user';
export const REFRESH_COOKIE = 'mazeEvents_refresh';

const DEFAULT_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days, as before

export interface KamanTokenSet {
  accessToken: string;
  refreshToken?: string;
  /** Unix seconds at which accessToken expires */
  expiresAt?: number;
}

/** `exp` (unix seconds) from a JWT payload, or null if it can't be read. */
export function jwtExpiry(token: string | undefined | null): number | null {
  try {
    const part = token?.split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')));
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}

/** Cookie options for the auth cookies: they live as long as the refresh token. */
export function authCookieOptions(refreshToken?: string | null) {
  const refreshExp = jwtExpiry(refreshToken);
  const maxAge = refreshExp
    ? Math.max(60, refreshExp - Math.floor(Date.now() / 1000))
    : DEFAULT_MAX_AGE_SECONDS;
  return {
    httpOnly: true,
    // secure: process.env.NODE_ENV === 'production',
    secure: false,
    sameSite: 'lax' as const,
    maxAge,
    path: '/',
  };
}

function kamanBaseUrl(): string {
  const raw = process.env.KAMAN_API_URL;
  return (raw && /^https?:\/\//i.test(raw) ? raw : 'https://app32.kaman.ai').replace(/\/$/, '');
}

// Parallel requests that hit an expired token at the same moment share one
// refresh call; the result is reused briefly for requests right behind them.
const inFlight = new Map<string, Promise<KamanTokenSet | null>>();
const recent = new Map<string, { tokens: KamanTokenSet; until: number }>();
const REUSE_MS = 30_000;

/** Exchange a refresh token for a new token set. Returns null if Kaman refuses it. */
export function refreshKamanTokens(refreshToken: string): Promise<KamanTokenSet | null> {
  const hit = recent.get(refreshToken);
  if (hit && hit.until > Date.now()) return Promise.resolve(hit.tokens);

  let pending = inFlight.get(refreshToken);
  if (!pending) {
    pending = requestRefresh(refreshToken).finally(() => inFlight.delete(refreshToken));
    inFlight.set(refreshToken, pending);
  }
  return pending;
}

async function requestRefresh(refreshToken: string): Promise<KamanTokenSet | null> {
  try {
    const res = await fetch(`${kamanBaseUrl()}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.accessToken) {
      console.warn(`[Auth] Token refresh refused: ${res.status} ${data?.error ?? data?.code ?? ''}`);
      return null;
    }
    const tokens: KamanTokenSet = {
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      expiresAt: data.expiresAt,
    };
    for (const [key, value] of recent) if (value.until <= Date.now()) recent.delete(key);
    recent.set(refreshToken, { tokens, until: Date.now() + REUSE_MS });
    return tokens;
  } catch (error) {
    console.warn('[Auth] Token refresh failed:', (error as Error)?.message);
    return null;
  }
}
