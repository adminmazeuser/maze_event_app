import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Read a database timestamp (scraped_at, updated_at, …) as a Date.
 * The API sends them as UTC text without a time zone, e.g.
 * "2026-12-16 19:44:15.812"; `new Date()` would read that as local time
 * (5h30 early in India). This reads it as UTC, so the browser shows the
 * correct local time (2026-12-17 01:14 IST).
 */
export function parseDbTimestamp(value: string | number | Date | null | undefined): Date {
  if (value instanceof Date) return value;
  if (typeof value === "string") {
    const s = value.trim();
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) {
      return new Date(`${s.replace(" ", "T")}Z`);
    }
    return new Date(s);
  }
  return new Date(value ?? NaN);
}

/** "YYYY-MM-DD" of a date in the browser's local time zone (not UTC). */
export function localDateKey(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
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
