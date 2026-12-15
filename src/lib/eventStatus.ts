/**
 * Event status from its dates:
 *   today < start_date              → "Upcoming"
 *   start_date ≤ today ≤ end_date   → "Active"
 *   today > end_date                → "Completed"
 *
 * "Today" is the calendar date in EVENT_TIMEZONE (default Asia/Kolkata), so
 * events switch at local midnight, not UTC midnight.
 */

import { prisma } from "./prisma";

export const EVENT_TIMEZONE = process.env.EVENT_TIMEZONE || "Asia/Kolkata";

/** Today's date in EVENT_TIMEZONE, as a Date at UTC midnight (how DATE columns are read). */
export function todayInEventTimezone(now = new Date()): Date {
  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: EVENT_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now); // "YYYY-MM-DD"
  return new Date(`${ymd}T00:00:00Z`);
}

export interface EventStatusSyncResult {
  today: string;
  upcoming: number;
  active: number;
  completed: number;
  total: number;
}

/**
 * Set every event's status from its dates. Only rows whose status is
 * different are written, in one transaction.
 */
export async function syncEventStatuses(now = new Date()): Promise<EventStatusSyncResult> {
  const today = todayInEventTimezone(now);

  const [upcoming, active, completed] = await prisma.$transaction([
    prisma.events.updateMany({
      where: { start_date: { gt: today }, end_date: { gte: today }, status: { not: "Upcoming" } },
      data: { status: "Upcoming" },
    }),
    prisma.events.updateMany({
      where: { start_date: { lte: today }, end_date: { gte: today }, status: { not: "Active" } },
      data: { status: "Active" },
    }),
    prisma.events.updateMany({
      where: { end_date: { lt: today }, status: { not: "Completed" } },
      data: { status: "Completed" },
    }),
  ]);

  return {
    today: today.toISOString().slice(0, 10),
    upcoming: upcoming.count,
    active: active.count,
    completed: completed.count,
    total: upcoming.count + active.count + completed.count,
  };
}
