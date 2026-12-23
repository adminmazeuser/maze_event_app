import { NextRequest, NextResponse } from "next/server";
import { Sql, formatDate, join, containsIgnoreCase, query, sql, toDate, userIdValue } from "@/lib/kdlDb";
import { getToken, getCachedKamanUser } from "@/lib/auth";
import { decodeJWT } from "@/util";

const ALLOWED_STATUSES = ["Active", "Upcoming", "Completed"];

/** Parse a date filter param to "YYYY-MM-DD"; an unparseable date fails the request. */
function parseDateParam(value: string): string {
  const date = toDate(value);
  if (!date) throw new Error(`invalid input syntax for type date: "${value}"`);
  return formatDate(date);
}


// GET: Retrieve paginated list of events
export async function GET(request: NextRequest) {
  try {
    /**
     * ============================================================
     * STEP 1: QUERY PARAMS
     * ============================================================
     */

    const { searchParams } = new URL(request.url);

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const limit = Math.max(1, Number(searchParams.get("limit") || 10));
    const offset = (page - 1) * limit;

    const search = searchParams.get("search")?.trim() || null;
    const statusParam = searchParams.get("status")?.trim() || null;
    const eventName = searchParams.get("eventName")?.trim() || null;
    const startDate = searchParams.get("startDate")?.trim() || null;
    const endDate = searchParams.get("endDate")?.trim() || null;
    const includePast = searchParams.get("includePast") === "true";

    const status =
      statusParam && ALLOWED_STATUSES.includes(statusParam)
        ? statusParam
        : null;

    /**
     * ============================================================
     * STEP 2: AUTH (OPTIONAL)
     * ============================================================
     */

    const token = await getToken();

    let userId: string | number | null = null;
    let effectiveRole: "admin" | "subscriber" | "public" = "public";

    if (token) {
      const kamanUser = await getCachedKamanUser(token);
      const decoded = decodeJWT(token);
      userId = decoded?.id ?? null;

      const roles: string[] =
        kamanUser?.roles?.map((r: any) => r.name) || [];

      const isAdmin =
        roles.includes("Admin") || roles.includes("Client Administrator");
      const isSubscriber = roles.includes("Subscriber");

      if (isAdmin) {
        effectiveRole = "admin";
      } else if (isSubscriber) {
        effectiveRole = "subscriber";
      }
    }

    /**
     * ============================================================
     * STEP 3: SUBSCRIBER — FETCH SUBSCRIBED EVENT IDS FIRST
     * ============================================================
     */

    let subscriberEventIds: number[] | null = null;

    if (effectiveRole === "subscriber" && userId) {
      const subscriptions = await query<{ event_id: number }>(
        sql`SELECT DISTINCT event_id FROM user_events WHERE user_id = ${userIdValue(userId)}`,
      );

      subscriberEventIds = subscriptions.map((row) => row.event_id);

      // Subscriber has no subscribed events — return empty immediately
      if (subscriberEventIds.length === 0) {
        return NextResponse.json({
          data: [],
          pagination: {
            page,
            limit,
            total: 0,
            totalPages: 0,
          },
          meta: {
            userId,
            effectiveRole,
          },
        });
      }
    }

    /**
     * ============================================================
     * STEP 4: BUILD FILTERS
     * ============================================================
     */

    const conditions: Sql[] = [];

    if (subscriberEventIds && subscriberEventIds.length > 0) {
      conditions.push(sql`id IN (${subscriberEventIds})`);
    }

    if (search) {
      conditions.push(
        sql`(${containsIgnoreCase(sql`name`, search)} OR ${containsIgnoreCase(sql`location`, search)})`,
      );
    }

    if (eventName) {
      conditions.push(containsIgnoreCase(sql`name`, eventName));
    }

    if (status) {
      conditions.push(sql`status = ${status}`);
    } else if (!includePast) {
      conditions.push(sql`status IN ('Active', 'Upcoming')`);
    }

    if (startDate && endDate) {
      const from = parseDateParam(startDate);
      const to = parseDateParam(endDate);
      conditions.push(sql`(
        (start_date >= ${from} AND start_date <= ${to})
        OR (end_date >= ${from} AND end_date <= ${to})
      )`);
    }

    const where = conditions.length ? sql`WHERE ${join(conditions, " AND ")}` : sql``;

    /**
     * ============================================================
     * STEP 5: QUERIES
     * ============================================================
     */

    const [events, countRows] = await Promise.all([
      query(sql`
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

    return NextResponse.json({
      data: events,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      meta: {
        userId,
        effectiveRole,
      },
    });
  } catch (error: any) {
    console.error("\n================ GET EVENTS LIST ERROR ================");
    console.error(error);

    return NextResponse.json(
      {
        error:
          error?.status === 401
            ? "Authentication required"
            : "Failed to retrieve events list",
        details: error?.message || "Unknown error",
      },
      {
        status: error?.status || 500,
      },
    );
  }
}
