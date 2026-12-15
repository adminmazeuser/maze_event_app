import { NextRequest, NextResponse } from "next/server";
import {
  prisma,
  Prisma,
  equalsIgnoreCase,
  isUniqueViolation,
  nextId,
  serialize,
  toDate,
} from "@/lib/prisma";
import { getToken } from "@/lib/auth";
import { decodeJWT } from "@/util";

const INT4_MAX = 2147483647;

// Ids that can match an INT id column. Anything else can't match a row
// (the old `id IN (...)` would simply not find it).
const toIntIds = (ids: string[]) =>
  ids
    .map((id) => Number(id))
    .filter((n) => Number.isInteger(n) && Math.abs(n) <= INT4_MAX);

export async function POST(request: NextRequest) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const user = await decodeJWT(token);

    if (user?.role === "admin") {
      return NextResponse.json({ error: "Admins already have access to all events" }, { status: 403 });
    }

    if (!user?.id) {
      return NextResponse.json({ error: "User ID not found" }, { status: 400 });
    }
    const userId = String(user.id);

    const body = await request.json();

    const toStringId = (v: unknown) => String(v);
    const addIds: string[] = [];
    const removeIds: string[] = [];

    // Backwards compat: { event_id } subscribes a single event
    if (body?.event_id != null) {
      addIds.push(toStringId(body.event_id));
    }
    if (Array.isArray(body?.add)) {
      addIds.push(...body.add.map(toStringId));
    }
    if (Array.isArray(body?.remove)) {
      removeIds.push(...body.remove.map(toStringId));
    }

    const uniqueAddIds = [...new Set(addIds)].filter(Boolean);
    const uniqueRemoveIds = [...new Set(removeIds)].filter(Boolean);

    if (uniqueAddIds.length === 0 && uniqueRemoveIds.length === 0) {
      return NextResponse.json({ error: "No events to add or remove" }, { status: 400 });
    }

    const addIntIds = toIntIds(uniqueAddIds);
    const lookupIntIds = [...new Set([...addIntIds, ...toIntIds(uniqueRemoveIds)])];

    // One round trip for both checks: which events exist, and which of the
    // requested events this user is already subscribed to.
    const [validEvents, existingSubscriptions] = await Promise.all([
      addIntIds.length > 0
        ? prisma.events.findMany({ where: { id: { in: addIntIds } }, select: { id: true } })
        : Promise.resolve([] as { id: number }[]),
      lookupIntIds.length > 0
        ? prisma.user_events.findMany({
            where: { user_id: userId, event_id: { in: lookupIntIds } },
            select: { event_id: true },
          })
        : Promise.resolve([] as { event_id: number }[]),
    ]);
    const validEventIds = new Set(validEvents.map((r) => String(r.id)));
    const subscribedEventIds = new Set(existingSubscriptions.map((r) => String(r.event_id)));

    const skipped: { event_id: string; reason: string }[] = [];

    /**
     * ADD: new subscriptions
     */
    const toAdd: string[] = [];
    for (const eventId of uniqueAddIds) {
      if (!validEventIds.has(eventId)) {
        skipped.push({ event_id: eventId, reason: "Event not found" });
        continue;
      }
      if (subscribedEventIds.has(eventId)) {
        skipped.push({ event_id: eventId, reason: "Already subscribed" });
        continue;
      }
      toAdd.push(eventId);
    }

    /**
     * REMOVE: unselected subscriptions (adds are applied first, so an event
     * both added and removed in one request ends up removed, as before)
     */
    const removed: string[] = [];
    for (const eventId of uniqueRemoveIds) {
      if (!subscribedEventIds.has(eventId) && !toAdd.includes(eventId)) {
        skipped.push({ event_id: eventId, reason: "Not subscribed" });
        continue;
      }
      removed.push(eventId);
    }

    // Apply both changes atomically; retry if another request took the ids.
    const subscribedAt = new Date();
    let subscribed: { id: number; event_id: string }[] = [];
    for (let attempt = 1; ; attempt++) {
      try {
        subscribed = await prisma.$transaction(async (tx) => {
          const added: { id: number; event_id: string }[] = [];
          if (toAdd.length > 0) {
            const firstId = await nextId(tx.user_events);
            added.push(...toAdd.map((event_id, i) => ({ id: firstId + i, event_id })));
            await tx.user_events.createMany({
              data: added.map(({ id, event_id }) => ({
                id,
                user_id: userId,
                event_id: Number(event_id),
                subscribed_at: subscribedAt,
              })),
            });
          }
          if (removed.length > 0) {
            await tx.user_events.deleteMany({
              where: { user_id: userId, event_id: { in: removed.map(Number) } },
            });
          }
          return added;
        });
        break;
      } catch (error) {
        if (attempt < 5 && isUniqueViolation(error)) continue;
        throw error;
      }
    }

    return NextResponse.json(
      {
        message: "Subscriptions updated",
        data: {
          user_id: user.id,
          subscribed,
          removed,
          skipped,
        },
      },
      { status: 200 },
    );
  } catch (error: any) {
    console.error("[Subscribe API] Error:", error?.message || error);

    if (error?.status === 401) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    return NextResponse.json({ error: "Failed to update subscriptions" }, { status: 500 });
  }
}

/**
 * API date filter → Date for a DATE column (time of day dropped, as Postgres
 * did when casting the string). An unparseable value fails the request, as
 * the old SQL did.
 */
function dateParam(value: string): Date {
  const date = toDate(value);
  if (!date) throw new Error(`invalid input syntax for type date: "${value}"`);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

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

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const page = Number(searchParams.get("page") || 1);
    const limit = Number(searchParams.get("limit") || 10);
    const offset = (page - 1) * limit;

    const searchQuery = searchParams.get("searchQuery");
    const status = searchParams.get("status");
    const startDate = searchParams.get("start_date");
    const endDate = searchParams.get("end_date");

    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const decoded = decodeJWT(token);
    const userId = decoded?.id;
    if (!userId) {
      return NextResponse.json({ error: "User ID not found" }, { status: 400 });
    }

    /**
     * FILTERS
     */
    const filters: Prisma.eventsWhereInput[] = [];

    if (searchQuery) {
      filters.push({
        OR: [
          { location: { contains: searchQuery, mode: "insensitive" } },
          { name: { contains: searchQuery, mode: "insensitive" } },
        ],
      });
    }

    if (status) {
      filters.push({ status: equalsIgnoreCase(status) });
    }

    // Events starting or ending between the two dates
    if (startDate && endDate) {
      const range = { gte: dateParam(startDate), lte: dateParam(endDate) };
      filters.push({ OR: [{ start_date: range }, { end_date: range }] });
    } else if (startDate) {
      filters.push({ start_date: { gte: dateParam(startDate) } });
    } else if (endDate) {
      filters.push({ end_date: { lte: dateParam(endDate) } });
    }

    // The old SQL failed on these; Prisma would treat a negative take as "from the end".
    if (!(limit >= 0)) throw new Error("LIMIT must not be negative");
    if (!(offset >= 0)) throw new Error("OFFSET must not be negative");

    const where: Prisma.eventsWhereInput = filters.length > 0 ? { AND: filters } : {};

    const [events, total] = await Promise.all([
      prisma.events.findMany({
        where,
        select: eventSelect,
        orderBy: [{ created_at: "desc" }, { id: "desc" }], // latest entry first
        skip: offset,
        take: limit,
      }),
      prisma.events.count({ where }),
    ]);

    // This user's subscriptions to the events on this page
    const subscriptions =
      events.length > 0
        ? await prisma.user_events.findMany({
            where: { user_id: String(userId), event_id: { in: events.map((e) => e.id) } },
            select: { event_id: true, user_id: true, subscribed_at: true },
          })
        : [];

    const subscriptionsByEvent = new Map<number, typeof subscriptions>();
    for (const sub of subscriptions) {
      const list = subscriptionsByEvent.get(sub.event_id) ?? [];
      list.push(sub);
      subscriptionsByEvent.set(sub.event_id, list);
    }

    // Same rows as the old LEFT JOIN: one per subscription, or one with
    // null user_id / subscribed_at when the user isn't subscribed.
    const data = events.flatMap((event) => {
      const subs = subscriptionsByEvent.get(event.id);
      const joined: { user_id: string | null; subscribed_at: Date | null }[] = subs ?? [
        { user_id: null, subscribed_at: null },
      ];
      return joined.map(({ user_id, subscribed_at }) => ({ ...event, user_id, subscribed_at }));
    });

    return NextResponse.json({
      data: serialize(data),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      filters: {
        searchQuery,
        status,
        startDate,
        endDate,
      },
      meta: {
        userId,
      },
    });
  } catch (error: any) {
    console.error("[Subscribe API GET] Error:", error);

    return NextResponse.json(
      {
        error: "Failed to retrieve events",
        details: error?.message || "Unknown error",
      },
      { status: error?.status || 500 },
    );
  }
}
