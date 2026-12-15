import { NextRequest, NextResponse } from "next/server";
import { prisma, serialize, toDate, Prisma } from "@/lib/prisma";
import { getToken, getCachedKamanUser } from "@/lib/auth";
import { decodeJWT } from "@/util";

const ALLOWED_STATUSES = ["Active", "Upcoming", "Completed"];

/** Parse a date filter param; an unparseable date fails the request as the SQL cast did. */
function parseDateParam(value: string): Date {
  const date = toDate(value);
  if (!date) throw new Error(`invalid input syntax for type date: "${value}"`);
  return date;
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
      const subscriptions = await prisma.user_events.findMany({
        where: { user_id: String(userId) },
        select: { event_id: true },
        distinct: ["event_id"],
      });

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

    const conditions: Prisma.eventsWhereInput[] = [];

    if (subscriberEventIds && subscriberEventIds.length > 0) {
      conditions.push({ id: { in: subscriberEventIds } });
    }

    if (search) {
      conditions.push({
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { location: { contains: search, mode: "insensitive" } },
        ],
      });
    }

    if (eventName) {
      conditions.push({ name: { contains: eventName, mode: "insensitive" } });
    }

    if (status) {
      conditions.push({ status });
    } else if (!includePast) {
      conditions.push({ status: { in: ["Active", "Upcoming"] } });
    }

    if (startDate && endDate) {
      const range = { gte: parseDateParam(startDate), lte: parseDateParam(endDate) };
      conditions.push({ OR: [{ start_date: range }, { end_date: range }] });
    }

    const where: Prisma.eventsWhereInput = { AND: conditions };

    /**
     * ============================================================
     * STEP 5: QUERIES
     * ============================================================
     */

    const [events, total] = await Promise.all([
      prisma.events.findMany({
        where,
        select: {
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
        },
        orderBy: [{ created_at: "desc" }, { id: "desc" }], // latest entry first
        // Postgres rounded fractional LIMIT/OFFSET values; Prisma needs integers.
        skip: Math.round(offset),
        take: Math.round(limit),
      }),
      prisma.events.count({ where }),
    ]);

    return NextResponse.json({
      data: serialize(events),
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
