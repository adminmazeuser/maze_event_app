import { NextResponse, type NextRequest } from 'next/server';
import {
  REFRESH_COOKIE,
  TOKEN_COOKIE,
  USER_COOKIE,
  authCookieOptions,
  jwtExpiry,
  refreshKamanTokens,
} from '@/lib/authTokens';

/**
 * Keep users logged in: when the Kaman access token is expired or about to
 * expire, get a new one with the refresh token before the request reaches
 * the page or API route. If the refresh token is also no longer valid,
 * the request goes through unchanged and the app logs the user out as before.
 */

// Refresh this long before the access token expires
const REFRESH_AHEAD_SECONDS = Number(process.env.AUTH_REFRESH_AHEAD_SECONDS) || 60;

// Login and logout manage the cookies themselves
const SKIP_PATHS = ['/api/auth/login', '/api/auth/logout'];

export async function proxy(request: NextRequest) {
  if (SKIP_PATHS.includes(request.nextUrl.pathname)) return NextResponse.next();

  const accessToken = request.cookies.get(TOKEN_COOKIE)?.value;
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  if (!accessToken || !refreshToken) return NextResponse.next();

  const exp = jwtExpiry(accessToken);
  if (exp === null || exp - Date.now() / 1000 > REFRESH_AHEAD_SECONDS) {
    return NextResponse.next();
  }

  const tokens = await refreshKamanTokens(refreshToken);
  if (!tokens) return NextResponse.next();

  const nextRefreshToken = tokens.refreshToken || refreshToken;

  // This request continues with the new token...
  request.cookies.set(TOKEN_COOKIE, tokens.accessToken);
  request.cookies.set(REFRESH_COOKIE, nextRefreshToken);
  const response = NextResponse.next({ request: { headers: request.headers } });

  // ...and the browser stores it for the next ones
  const options = authCookieOptions(nextRefreshToken);
  response.cookies.set(TOKEN_COOKIE, tokens.accessToken, options);
  response.cookies.set(REFRESH_COOKIE, nextRefreshToken, options);
  const userCookie = request.cookies.get(USER_COOKIE)?.value;
  if (userCookie) {
    response.cookies.set(USER_COOKIE, userCookie, { ...options, httpOnly: false });
  }

  console.log(`[Auth] Access token refreshed for ${request.nextUrl.pathname}`);
  return response;
}

export const config = {
  matcher: ['/api/:path*', '/dashboard/:path*'],
};
