/**
 * Event listing logic for the role-specific events APIs:
 *   GET /api/events/admin       → getAdminEvents
 *   GET /api/events/subscriber  → getSubscriberEvents
 * The UI decides which one to call from the user's role (src/lib/eventsApi.ts).
 *
 * The filters and queries are the ones the old GET /api/events used,
 * unchanged.
 */

import { prisma, serialize, toDate, Prisma } from "@/lib/prisma";
import { getToken, getCachedKamanUser } from "@/lib/auth";
import { decodeJWT } from "@/util";

const ALLOWED_STATUSES = ["Active", "Upcoming", "Completed"];

const eventSelect = {
  id: true,
  name: true,
  description: true,
  start_date: true,
  end_date: true,
  location: true,
  sponsors_portal_link: true,
  isFree: true,
  status: true,
  created_at: true,
} as const;

/** Parse a date filter param; an unparseable date fails the request as the SQL cast did. */
function parseDateParam(value: string): Date {
  const date = toDate(value);
  if (!date) throw new Error(`invalid input syntax for type date: "${value}"`);
  return date;
}

type SubscriberSponsorRow = {
  id: string;
  event_id: number;
  name: string;
  logo_url: string;
  raw_tier: string;
  canonical_tier: string;
  website_url: string;
  changed: boolean;
  created_at: string;
  updated_at: string;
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
    // Postgres rounded fractional LIMIT/OFFSET values; Prisma needs integers.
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
    // Only whole ids in Int range can match a row (Prisma rejects anything else)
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
  const filters: Prisma.Sql[] = [
    Prisma.sql`e.id IN (SELECT ue.event_id FROM "public"."user_events" ue WHERE ue.user_id = ${String(userId)})`,
  ];

  if (q.requestedEventIds.length) {
    filters.push(
      q.matchableEventIds.length ? Prisma.sql`e.id IN (${Prisma.join(q.matchableEventIds)})` : Prisma.sql`FALSE`,
    );
  }

  if (!q.includePast && !q.status) {
    filters.push(Prisma.sql`e.status IN ('Active', 'Upcoming')`);
  }

  if (q.tier) {
    filters.push(Prisma.sql`(
      LOWER(COALESCE(t.tier_name, s.tier)) LIKE LOWER(${`%${q.tier}%`})
      OR s.id IS NULL
    )`);
  }

  if (q.changed !== null) {
    filters.push(Prisma.sql`(s.changed = ${q.changed} OR s.id IS NULL)`);
  }

  if (q.status) {
    filters.push(Prisma.sql`LOWER(e.status) = LOWER(${q.status})`);
  }

  if (q.eventName) {
    filters.push(Prisma.sql`LOWER(e.name) LIKE LOWER(${`%${q.eventName}%`})`);
  }

  if (q.search) {
    filters.push(Prisma.sql`LOWER(COALESCE(s.name, '')) LIKE LOWER(${`%${q.search}%`})`);
  }

  if (q.startDate && q.endDate) {
    filters.push(Prisma.sql`(
      e.start_date BETWEEN ${q.startDate}::date AND ${q.endDate}::date
      OR e.end_date BETWEEN ${q.startDate}::date AND ${q.endDate}::date
    )`);
  }

  const whereClause = Prisma.sql`WHERE ${Prisma.join(filters, " AND ")}`;

  const fromClause = Prisma.sql`
    FROM "public"."events" e
    LEFT JOIN "public"."sponsors" s ON e.id = s.event_id
    LEFT JOIN "public"."mapping_tier_name" m ON m.found_name = s.tier
    LEFT JOIN "public"."tiers" t ON t.id = m.tier_id
  `;

  const [countRows, sponsorRows] = await Promise.all([
    prisma.$queryRaw<{ total: bigint }[]>`
      SELECT COUNT(DISTINCT s.id) AS total
      ${fromClause}
      ${whereClause}
    `,
    prisma.$queryRaw<unknown[]>`
      SELECT
        COALESCE(s.id::text, '') AS id,
        e.id AS event_id,
        COALESCE(s.name, '') AS name,
        COALESCE(s.logo_url, '') AS logo_url,
        COALESCE(s.tier, '') AS raw_tier,
        COALESCE(t.tier_name, '') AS canonical_tier,
        COALESCE(s.website_url, '') AS website_url,
        COALESCE(s.changed, false) AS changed,
        COALESCE(s.created_at::text, '') AS created_at,
        COALESCE(s.updated_at::text, '') AS updated_at,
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
    `,
  ]);

  const totalSponsors = Number(countRows[0]?.total || 0);
  const sponsors = serialize<SubscriberSponsorRow[]>(sponsorRows);

  const responseData = sponsors.map((sponsor) => ({
    id: sponsor.id,
    user_id: userId,
    name: sponsor.name,
    tier: sponsor.canonical_tier || sponsor.raw_tier,
    logo_url: sponsor.logo_url,
    website_url: sponsor.website_url,
    changed: sponsor.changed,
    created_at: sponsor.created_at,
    updated_at: sponsor.updated_at,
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
  const conditions: Prisma.eventsWhereInput[] = [];

  if (q.requestedEventIds.length) {
    conditions.push({ id: { in: q.matchableEventIds } });
  }

  if (q.search) {
    conditions.push({
      OR: [
        { name: { contains: q.search, mode: "insensitive" } },
        { location: { contains: q.search, mode: "insensitive" } },
      ],
    });
  }

  if (q.status) {
    conditions.push({ status: q.status });
  } else if (!q.includePast) {
    conditions.push({ status: { in: ["Active", "Upcoming"] } });
  }

  if (q.startDate && q.endDate) {
    const range = { gte: parseDateParam(q.startDate), lte: parseDateParam(q.endDate) };
    conditions.push({ OR: [{ start_date: range }, { end_date: range }] });
  }

  const where: Prisma.eventsWhereInput = { AND: conditions };

  const [events, total] = await Promise.all([
    prisma.events.findMany({
      where,
      select: eventSelect,
      orderBy: [{ created_at: "desc" }, { id: "desc" }], // latest entry first
      skip: q.skip,
      take: q.take,
    }),
    prisma.events.count({ where }),
  ]);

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

  const [userEvents, sponsors] = await Promise.all([
    prisma.user_events.findMany({
      where: { event_id: { in: eventIds } },
      select: { event_id: true, user_id: true, subscribed_at: true },
    }),
    prisma.sponsors.findMany({
      where: { event_id: { in: eventIds } },
      select: {
        id: true,
        event_id: true,
        name: true,
        logo_url: true,
        tier: true,
        website_url: true,
        changed: true,
        created_at: true,
        updated_at: true,
      },
    }),
  ]);

  // One subscription per event (the last row wins, as before)
  const userEventsMap = new Map<number, { user_id: string; subscribed_at: Date }>();
  for (const row of userEvents) {
    userEventsMap.set(row.event_id, { user_id: row.user_id, subscribed_at: row.subscribed_at });
  }

  const sponsorsMap = new Map<number, Omit<(typeof sponsors)[number], "event_id">[]>();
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
    };
  });

  return { data: serialize(paginatedEvents), pagination, meta };
}

/** Error response body used by the events GET APIs (same shape as before). */
export function eventsErrorBody(error: any) {
  return {
    error: error?.status === 401 ? "Authentication required" : "Failed to retrieve events",
    details: error?.message || "Unknown error",
  };
}
