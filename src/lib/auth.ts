import { cookies } from 'next/headers';
import type { User } from '@/types';

const TOKEN_COOKIE = 'mazeEvents_token';
const USER_COOKIE = 'mazeEvents_user';

/**
 * Get the authentication token from cookies (server-side)
 */
export async function getToken(): Promise<string | undefined> {
  const cookieStore = await cookies();
  console.log('========Retrieving token from cookies:============');
  console.log(cookieStore.getAll());
  console.log('========Retrieving token from cookies:============');
  
  
  return cookieStore.get(TOKEN_COOKIE)?.value;
}

/**
 * Get the current user from cookies (server-side)
 */
export async function getCurrentUser(): Promise<User | null> {
  const cookieStore = await cookies();
  const userJson = cookieStore.get(USER_COOKIE)?.value;
  console.log("=============userJson==============");
  console.log(userJson);
  
  console.log("=============userJson==============");


  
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
  console.log("=============isAuthenticated token==============");
  console.log(token);
  console.log("=============isAuthenticated token==============");
  
  
  return !!token;
}

/**
 * Set authentication cookies (used in API routes)
 */
export async function setAuthCookies(token: string, user: User): Promise<void> {
  const cookieStore = await cookies();

  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    maxAge: 60 * 60 * 24 * 7, // 7 days
    path: '/',
  };

  cookieStore.set(TOKEN_COOKIE, token, cookieOptions);
  cookieStore.set(USER_COOKIE, JSON.stringify(user), {
    ...cookieOptions,
    httpOnly: false, // Allow client-side access to user info
  });
}

/**
 * Clear authentication cookies (used in API routes)
 */
export async function clearAuthCookies(): Promise<void> {
  const cookieStore = await cookies();

  cookieStore.delete(TOKEN_COOKIE);
  cookieStore.delete(USER_COOKIE);
}
