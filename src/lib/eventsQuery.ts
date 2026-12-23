/**
 * Event listing logic for the role-specific events APIs:
 *   GET /api/events/admin       → getAdminEvents
 *   GET /api/events/subscriber  → getSubscriberEvents
 * The UI decides which one to call from the user's role (src/lib/eventsApi.ts).
 *
 * The filters and queries are the ones the old GET /api/events used,
 * unchanged.
 */

import { Sql, containsIgnoreCase, formatDate, join, query, sql, toDate, userIdValue } from "@/lib/kdlDb";
import { getToken, getCachedKamanUser } from "@/lib/auth";
import { decodeJWT } from "@/util";

const ALLOWED_STATUSES = ["Active", "Upcoming", "Completed"];

const EVENT_COLUMNS = sql`id, name, description, start_date, end_date, location, sponsors_portal_link, "isFree", status, created_at, series_id, edition_year`;

/** Parse a date filter param to "YYYY-MM-DD"; an unparseable date fails the request. */
function parseDateParam(value: string): string {
  const date = toDate(value);
  if (!date) throw new Error(`invalid input syntax for type date: "${value}"`);
  return formatDate(date);
}

// Sponsor columns use sponsor_* aliases: the lake (DataFusion) rejects an
// alias that repeats a column name used in ORDER BY (e.g. created_at).
type SubscriberSponsorRow = {
  sponsor_key: string;
  event_id: number;
  sponsor_name: string;
  logo_url: string;
  raw_tier: string;
  canonical_tier: string;
  sponsor_website_url: string;
  sponsor_changed: boolean;
  sponsor_created_at: string;
  sponsor_updated_at: string;
  event_name: string;
  event_description: string | null;
  start_date: string;
  end_date: string;
  location: string | null;
  status: string;
};

export type EventsRole = "admin" | "subscriber" | "public";

// ============================================================
// QUERY PARAMS
// ============================================================

export interface EventsQuery {
  page: number;
  limit: number;
  take: number;
  skip: number;
  tier: string | null;
  changed: boolean | null;
  search: string | null;
  status: string | null;
  eventName: string | null;
  startDate: string | null;
  endDate: string | null;
  includePast: boolean;
  requestedEventIds: number[];
  matchableEventIds: number[];
}

export function parseEventsQuery(searchParams: URLSearchParams): EventsQuery {
  const page = Math.max(1, Number(searchParams.get("page") || 1));
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 10)));
  const offset = (page - 1) * limit;

  const changedParam = searchParams.get("changed");
  const statusParam = searchParams.get("status")?.trim() || null;
  const eventIdsParam = searchParams.get("eventIds")?.trim() || null;

  const requestedEventIds: number[] = eventIdsParam
    ? eventIdsParam
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isFinite(n) && n > 0)
    : [];

  return {
    page,
    limit,
    // LIMIT/OFFSET need integers
    take: Math.round(limit),
    skip: Math.round(offset),
    tier: searchParams.get("tier")?.trim() || null,
    changed:
      changedParam?.toLowerCase() === "true"
        ? true
        : changedParam?.toLowerCase() === "false"
          ? false
          : null,
    search: searchParams.get("search")?.trim() || null,
    status: statusParam && ALLOWED_STATUSES.includes(statusParam) ? statusParam : null,
    eventName: searchParams.get("eventName")?.trim() || null,
    startDate: searchParams.get("startDate")?.trim() || null,
    endDate: searchParams.get("endDate")?.trim() || null,
    includePast: searchParams.get("includePast") === "true",
    requestedEventIds,
    // Only whole ids in Int range can match a row
    matchableEventIds: requestedEventIds.filter((n) => Number.isInteger(n) && n <= 2147483647),
  };
}

// ============================================================
// AUTH: who is calling, and with which role
// ============================================================

export interface EventsCaller {
  loggedIn: boolean;
  userId: string | number | null;
  role: EventsRole;
}

export async function resolveEventsCaller(): Promise<EventsCaller> {
  const token = await getToken();
  if (!token) return { loggedIn: false, userId: null, role: "public" };

  let roles: string[] = [];
  const kamanUser = await getCachedKamanUser(token);
  if (kamanUser) {
    roles = (kamanUser.roles || []).map((r: any) => r.name);
  }

  const decoded = decodeJWT(token);
  const userId = decoded?.id || null;

  const roleSet = new Set(roles);
  let role: EventsRole = "public";
  if (roleSet.has("Admin") || roleSet.has("Client Administrator")) {
    role = "admin";
  } else if (roleSet.has("Subscriber")) {
    role = "subscriber";
  }

  return { loggedIn: true, userId, role };
}

// ============================================================
// SUBSCRIBER FLOW
// One row per sponsor of the user's subscribed events (events
// without sponsors appear once), with tier names resolved.
// ============================================================

export async function getSubscriberEvents(q: EventsQuery, userId: string | number) {
  const filters: Sql[] = [
    sql`e.id IN (SELECT ue.event_id FROM user_events ue WHERE ue.user_id = ${userIdValue(userId)})`,
  ];

  if (q.requestedEventIds.length) {
    filters.push(q.matchableEventIds.length ? sql`e.id IN (${q.matchableEventIds})` : sql`FALSE`);
  }

  if (!q.includePast && !q.status) {
    filters.push(sql`e.status IN ('Active', 'Upcoming')`);
  }

  if (q.tier) {
    filters.push(sql`(
      LOWER(COALESCE(t.tier_name, s.tier)) LIKE LOWER(${`%${q.tier}%`})
      OR s.id IS NULL
    )`);
  }

  if (q.changed !== null) {
    filters.push(sql`(s.changed = ${q.changed} OR s.id IS NULL)`);
  }

  if (q.status) {
    filters.push(sql`LOWER(e.status) = LOWER(${q.status})`);
  }

  if (q.eventName) {
    filters.push(sql`LOWER(e.name) LIKE LOWER(${`%${q.eventName}%`})`);
  }

  if (q.search) {
    filters.push(sql`LOWER(COALESCE(s.name, '')) LIKE LOWER(${`%${q.search}%`})`);
  }

  if (q.startDate && q.endDate) {
    const from = parseDateParam(q.startDate);
    const to = parseDateParam(q.endDate);
    filters.push(sql`(
      e.start_date BETWEEN ${from} AND ${to}
      OR e.end_date BETWEEN ${from} AND ${to}
    )`);
  }

  const whereClause = sql`WHERE ${join(filters, " AND ")}`;

  const fromClause = sql`
    FROM events e
    LEFT JOIN sponsors s ON e.id = s.event_id
    LEFT JOIN mapping_tier_name m ON m.found_name = s.tier
    LEFT JOIN tiers t ON t.id = m.tier_id
  `;

  const [countRows, sponsors] = await Promise.all([
    query<{ total: number }>(sql`
      SELECT COUNT(DISTINCT s.id) AS total
      ${fromClause}
      ${whereClause}
    `),
    query<SubscriberSponsorRow>(sql`
      SELECT
        COALESCE(CAST(s.id AS VARCHAR), '') AS sponsor_key,
        e.id AS event_id,
        COALESCE(s.name, '') AS sponsor_name,
        COALESCE(s.logo_url, '') AS logo_url,
        COALESCE(s.tier, '') AS raw_tier,
        COALESCE(t.tier_name, '') AS canonical_tier,
        COALESCE(s.website_url, '') AS sponsor_website_url,
        COALESCE(s.changed, false) AS sponsor_changed,
        COALESCE(s.created_at, '') AS sponsor_created_at,
        COALESCE(s.updated_at, '') AS sponsor_updated_at,
        e.name AS event_name,
        e.description AS event_description,
        e.start_date,
        e.end_date,
        e.location,
        e.status
      ${fromClause}
      ${whereClause}
      ORDER BY e.created_at DESC, e.id DESC, s.id DESC
      LIMIT ${q.take}
      OFFSET ${q.skip}
    `),
  ]);

  const totalSponsors = Number(countRows[0]?.total || 0);

  const responseData = sponsors.map((sponsor) => ({
    id: String(sponsor.sponsor_key),
    user_id: userId,
    name: sponsor.sponsor_name,
    tier: sponsor.canonical_tier || sponsor.raw_tier,
    logo_url: sponsor.logo_url,
    website_url: sponsor.sponsor_website_url,
    changed: sponsor.sponsor_changed,
    created_at: sponsor.sponsor_created_at,
    updated_at: sponsor.sponsor_updated_at,
    event: {
      id: sponsor.event_id,
      name: sponsor.event_name,
      description: sponsor.event_description,
      start_date: sponsor.start_date,
      end_date: sponsor.end_date,
      location: sponsor.location,
      status: sponsor.status,
      user_id: userId,
    },
  }));

  return {
    data: responseData,
    pagination: {
      page: q.page,
      limit: q.limit,
      total: totalSponsors,
      totalPages: Math.ceil(totalSponsors / q.limit),
    },
  };
}

// ============================================================
// ADMIN FLOW
// Events with their sponsors and subscription.
// ============================================================

export async function getAdminEvents(
  q: EventsQuery,
  userId: string | number | null,
  effectiveRole: EventsRole,
) {
  const conditions: Sql[] = [];

  if (q.requestedEventIds.length) {
    conditions.push(q.matchableEventIds.length ? sql`id IN (${q.matchableEventIds})` : sql`FALSE`);
  }

  if (q.search) {
    conditions.push(
      sql`(${containsIgnoreCase(sql`name`, q.search)} OR ${containsIgnoreCase(sql`location`, q.search)})`,
    );
  }

  if (q.status) {
    conditions.push(sql`status = ${q.status}`);
  } else if (!q.includePast) {
    conditions.push(sql`status IN ('Active', 'Upcoming')`);
  }

  if (q.startDate && q.endDate) {
    const from = parseDateParam(q.startDate);
    const to = parseDateParam(q.endDate);
    conditions.push(sql`(
      (start_date >= ${from} AND start_date <= ${to})
      OR (end_date >= ${from} AND end_date <= ${to})
    )`);
  }

  const where = conditions.length ? sql`WHERE ${join(conditions, " AND ")}` : sql``;

  type EventRow = {
    id: number;
    name: string;
    description: string | null;
    start_date: string;
    end_date: string;
    location: string | null;
    sponsors_portal_link: string | null;
    isFree: boolean | null;
    status: string;
    created_at: string;
    series_id: number | null;
    edition_year: number | null;
  };

  const [events, countRows] = await Promise.all([
    query<EventRow>(sql`
      SELECT ${EVENT_COLUMNS}
      FROM events
      ${where}
      ORDER BY created_at DESC, id DESC
      LIMIT ${q.take} OFFSET ${q.skip}
    `), // latest entry first
    query<{ total: number }>(sql`SELECT COUNT(*) AS total FROM events ${where}`),
  ]);
  const total = Number(countRows[0]?.total ?? 0);

  const pagination = {
    page: q.page,
    limit: q.limit,
    total,
    totalPages: Math.ceil(total / q.limit),
  };
  const meta = { userId, effectiveRole };

  if (events.length === 0) {
    return { data: [], pagination, meta };
  }

  const eventIds = events.map((e) => e.id);

  type SponsorRow = {
    id: number;
    event_id: number;
    name: string;
    logo_url: string | null;
    tier: string | null;
    website_url: string | null;
    changed: boolean;
    created_at: string;
    updated_at: string;
  };

  const seriesIds = [
    ...new Set(events.map((e) => e.series_id).filter((id): id is number => id != null).map(Number)),
  ];

  const [userEvents, sponsors, seriesRows] = await Promise.all([
    query<{ event_id: number; user_id: string | number | null; subscribed_at: string }>(sql`
      SELECT event_id, user_id, subscribed_at FROM user_events WHERE event_id IN (${eventIds})
    `),
    query<SponsorRow>(sql`
      SELECT id, event_id, name, logo_url, tier, website_url, changed, created_at, updated_at
      FROM sponsors
      WHERE event_id IN (${eventIds})
    `),
    // Series name for the edition link on the Events page
    seriesIds.length
      ? query<{ id: number; name: string }>(sql`SELECT id, name FROM event_series WHERE id IN (${seriesIds})`)
      : Promise.resolve([] as { id: number; name: string }[]),
  ]);
  const seriesById = new Map(seriesRows.map((s) => [Number(s.id), { id: Number(s.id), name: s.name }]));

  // One subscription per event (the last row wins, as before)
  const userEventsMap = new Map<number, { user_id: string | number | null; subscribed_at: string }>();
  for (const row of userEvents) {
    userEventsMap.set(row.event_id, { user_id: row.user_id, subscribed_at: row.subscribed_at });
  }

  const sponsorsMap = new Map<number, Omit<SponsorRow, "event_id">[]>();
  for (const { event_id, ...sponsor } of sponsors) {
    const list = sponsorsMap.get(event_id);
    if (list) list.push(sponsor);
    else sponsorsMap.set(event_id, [sponsor]);
  }

  const paginatedEvents = events.map((event) => {
    const userEvent = userEventsMap.get(event.id);
    return {
      ...event,
      user_id: userEvent?.user_id,
      subscribed_at: userEvent?.subscribed_at,
      sponsors: sponsorsMap.get(event.id) || [],
      series: event.series_id != null ? (seriesById.get(Number(event.series_id)) ?? null) : null,
    };
  });

  return { data: paginatedEvents, pagination, meta };
}

/** Error response body used by the events GET APIs (same shape as before). */
export function eventsErrorBody(error: any) {
  return {
    error: error?.status === 401 ? "Authentication required" : "Failed to retrieve events",
    details: error?.message || "Unknown error",
  };
}
