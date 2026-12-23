/**
 * Event status from its dates:
 *   today < start_date              → "Upcoming"
 *   start_date ≤ today ≤ end_date   → "Active"
 *   today > end_date                → "Completed"
 *
 * "Today" is the calendar date in EVENT_TIMEZONE (default Asia/Kolkata), so
 * events switch at local midnight, not UTC midnight.
 */

import { formatDate, sql, updateRows } from "./kdlDb";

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
 * different are written. Dates are "YYYY-MM-DD" text, so they compare as dates.
 */
export async function syncEventStatuses(now = new Date()): Promise<EventStatusSyncResult> {
  const today = formatDate(todayInEventTimezone(now));

  const upcoming = await updateRows(
    "events",
    { status: "Upcoming" },
    sql`start_date > ${today} AND end_date >= ${today} AND status <> 'Upcoming'`,
  );
  const active = await updateRows(
    "events",
    { status: "Active" },
    sql`start_date <= ${today} AND end_date >= ${today} AND status <> 'Active'`,
  );
  const completed = await updateRows(
    "events",
    { status: "Completed" },
    sql`end_date < ${today} AND status <> 'Completed'`,
  );

  return {
    today,
    upcoming,
    active,
    completed,
    total: upcoming + active + completed,
  };
}
