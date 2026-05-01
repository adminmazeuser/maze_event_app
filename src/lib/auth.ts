import { cookies } from 'next/headers';
import type { User } from '@/types';
import { headers } from 'next/headers';
import type { NextResponse } from 'next/server';

const TOKEN_COOKIE = 'mazeEvents_token';
const USER_COOKIE = 'mazeEvents_user';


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
export function setAuthCookies(response: NextResponse, token: string, user: User): void {
  console.log("======================from setAuthCookies================");
  
console.log("Token",token);
console.log("user",user);

  console.log("======================from setAuthCookies================");

  const cookieOptions = {
    httpOnly: true,
    // secure: process.env.NODE_ENV === 'production',
    secure:false,
    sameSite: 'lax' as const,
    maxAge: 60 * 60 * 24 * 7, // 7 days
    path: '/',
  };

  response.cookies.set(TOKEN_COOKIE, token, cookieOptions);
  response.cookies.set(USER_COOKIE, JSON.stringify(user), {
    ...cookieOptions,
    httpOnly: false, // Allow client-side access to user info
  });
}

/**
 * Clear authentication cookies (used in API routes)
 */
export function clearAuthCookies(response: NextResponse): void {
  response.cookies.delete(TOKEN_COOKIE);
  response.cookies.delete(USER_COOKIE);
}

export async function getUserFromCookie() {
  const cookieStore = await cookies();

  const userCookie =
    cookieStore.get(USER_COOKIE)?.value;
console.log("====================userCookie",userCookie);

  if (!userCookie) {
    return null;
  }

  try {
    return JSON.parse(userCookie);
  } catch (error) {
    console.error('Failed to parse user cookie', error);
    return null;
  }
}
