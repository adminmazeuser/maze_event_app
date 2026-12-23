import { NextResponse } from "next/server";
import { todayInEventTimezone } from "./eventStatus";

/** A sensible edition year (1990 … next year + 5), else null. */
export function parseEditionYear(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  const max = new Date().getUTCFullYear() + 5;
  return Number.isInteger(n) && n >= 1990 && n <= max ? n : null;
}

/** Positive whole id, else null. */
export function parseId(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : null;
}

/** Event status from its dates (same rule as the daily status job). */
export function statusFromDates(start: Date, end: Date): "Upcoming" | "Active" | "Completed" {
  const today = todayInEventTimezone().getTime();
  if (today < start.getTime()) return "Upcoming";
  if (today > end.getTime()) return "Completed";
  return "Active";
}

/** Same calendar date in another year (29 Feb → 28 Feb). */
export function shiftToYear(date: Date, year: number): Date {
  const month = date.getUTCMonth();
  const day = Math.min(date.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  return new Date(Date.UTC(year, month, day));
}

export function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim();
  return s ? s : null;
}

/** http(s) URL, else null */
export function cleanUrl(value: unknown): string | null {
  const s = cleanText(value);
  if (!s) return null;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export const badRequest = (error: string) => NextResponse.json({ error }, { status: 400 });
export const notFound = (error = "Series not found") => NextResponse.json({ error }, { status: 404 });

/** Tier rank: 1–100, null to clear; false when invalid. */
export function parseRank(value: unknown): number | null | false {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : false;
}
