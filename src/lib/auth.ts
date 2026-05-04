import { cookies } from 'next/headers';
import type { User } from '@/types';
import { headers } from 'next/headers';
import type { NextResponse } from 'next/server';

const TOKEN_COOKIE = 'mazeEvents_token';
const USER_COOKIE = 'mazeEvents_user';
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
console.log("============cookiesStore================");
console.log(cookieToken);

console.log("============cookiesStore================");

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
