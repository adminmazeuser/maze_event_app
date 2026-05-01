import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Auth-aware fetch wrapper.
 * Intercepts 401 responses, clears auth cookies, and redirects to login.
 */
export async function fetchWithAuth(
  url: string,
  options?: RequestInit
): Promise<Response> {
  const res = await fetch(url, {
    ...options,
    credentials: 'include', // Include cookies in the request
  });

  if (res.status === 401) {
    // Token is invalid/expired — clear cookies and redirect to login
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore logout errors
    }

    if (typeof window !== "undefined") {
      window.location.href = "/auth?expired=true";
    }

    throw new Error("Session expired. Redirecting to login.");
  }

  return res;
}
