import { NextRequest, NextResponse } from "next/server";
import {
  Sql,
  deleteRows,
  formatDate,
  insertManyWithNextIds,
  join,
  containsIgnoreCase,
  query,
  sql,
  toDate,
  userIdValue,
} from "@/lib/kdlDb";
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
    const userId = userIdValue(user.id);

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
        ? query<{ id: number }>(sql`SELECT id FROM events WHERE id IN (${addIntIds})`)
        : Promise.resolve([] as { id: number }[]),
      lookupIntIds.length > 0
        ? query<{ event_id: number }>(sql`
            SELECT event_id FROM user_events
            WHERE user_id = ${userId} AND event_id IN (${lookupIntIds})
          `)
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

    // Adds first, then removes (an event both added and removed ends up removed)
    const subscribedAt = new Date();
    let subscribed: { id: number; event_id: string }[] = [];
    if (toAdd.length > 0) {
      const firstId = await insertManyWithNextIds(
        "user_events",
        toAdd.map((event_id) => ({
          user_id: userId,
          event_id: Number(event_id),
          subscribed_at: subscribedAt,
        })),
      );
      subscribed = toAdd.map((event_id, i) => ({ id: firstId + i, event_id }));
    }
    if (removed.length > 0) {
      await deleteRows(
        "user_events",
        sql`user_id = ${userId} AND event_id IN (${removed.map(Number)})`,
      );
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
 * API date filter → "YYYY-MM-DD" (time of day dropped). An unparseable value
 * fails the request, as the old SQL did.
 */
function dateParam(value: string): string {
  const date = toDate(value);
  if (!date) throw new Error(`invalid input syntax for type date: "${value}"`);
  return formatDate(date);
}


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
};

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
    const filters: Sql[] = [];

    if (searchQuery) {
      filters.push(
        sql`(${containsIgnoreCase(sql`location`, searchQuery)} OR ${containsIgnoreCase(sql`name`, searchQuery)})`,
      );
    }

    if (status) {
      filters.push(sql`LOWER(status) = LOWER(${status})`);
    }

    // Events starting or ending between the two dates
    if (startDate && endDate) {
      const from = dateParam(startDate);
      const to = dateParam(endDate);
      filters.push(sql`(
        (start_date >= ${from} AND start_date <= ${to})
        OR (end_date >= ${from} AND end_date <= ${to})
      )`);
    } else if (startDate) {
      filters.push(sql`start_date >= ${dateParam(startDate)}`);
    } else if (endDate) {
      filters.push(sql`end_date <= ${dateParam(endDate)}`);
    }

    if (!(limit >= 0)) throw new Error("LIMIT must not be negative");
    if (!(offset >= 0)) throw new Error("OFFSET must not be negative");

    const where = filters.length > 0 ? sql`WHERE ${join(filters, " AND ")}` : sql``;

    const [events, countRows] = await Promise.all([
      query<EventRow>(sql`
        SELECT id, name, description, start_date, end_date, location,
               sponsors_portal_link, "isFree", status, created_at
        FROM events
        ${where}
        ORDER BY created_at DESC, id DESC
        LIMIT ${Math.round(limit)} OFFSET ${Math.round(offset)}
      `), // latest entry first
      query<{ total: number }>(sql`SELECT COUNT(*) AS total FROM events ${where}`),
    ]);
    const total = Number(countRows[0]?.total ?? 0);

    // This user's subscriptions to the events on this page
    const subscriptions =
      events.length > 0
        ? await query<{ event_id: number; user_id: string | number | null; subscribed_at: string }>(sql`
            SELECT event_id, user_id, subscribed_at FROM user_events
            WHERE user_id = ${userIdValue(userId)} AND event_id IN (${events.map((e) => e.id)})
          `)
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
      const joined: { user_id: string | number | null; subscribed_at: string | null }[] = subs ?? [
        { user_id: null, subscribed_at: null },
      ];
      return joined.map(({ user_id, subscribed_at }) => ({ ...event, user_id, subscribed_at }));
    });

    return NextResponse.json({
      data,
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
