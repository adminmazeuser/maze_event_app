import { NextRequest, NextResponse } from "next/server";
import { pgDb, sqlText } from "@/lib/db";
import { getKamanClient } from "@/lib/kaman";
import { TABLES } from "@/lib/kdl";
import { getToken, getCachedKamanUser } from "@/lib/auth";
import { decodeJWT } from "@/util";

const EVENTS_TABLE = TABLES.find((table) => table.table_name === "events");

// GET: Retrieve paginated list of events
export async function GET(request: NextRequest) {
  try {
    console.log("\n================ GET EVENTS LIST API ================");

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

    const ALLOWED_STATUSES = ["Active", "Upcoming", "Completed"];
    const status =
      statusParam && ALLOWED_STATUSES.includes(statusParam)
        ? statusParam
        : null;

    console.log({
      page,
      limit,
      offset,
      search,
      status,
      eventName,
      startDate,
      endDate,
      includePast,
    });

    /**
     * ============================================================
     * STEP 2: TABLE CONFIG
     * ============================================================
     */

    const lakeName = process.env.KDL_LAKEHOUSE || "mazeevents";
    const schema = EVENTS_TABLE?.schema_name || "main";
    const table = EVENTS_TABLE?.table_name || "events";

    /**
     * ============================================================
     * STEP 3: AUTH (OPTIONAL)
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

    console.log({ userId, effectiveRole });

    const kaman = getKamanClient(token || undefined);

    /**
     * ============================================================
     * STEP 4: SUBSCRIBER — FETCH SUBSCRIBED EVENT IDS FIRST
     * ============================================================
     */

    let subscriberEventIds: number[] | null = null;

    if (effectiveRole === "subscriber" && userId) {
      const subscriberEventsSQL = `
        SELECT DISTINCT event_id
        FROM "${schema}"."user_events"
        WHERE user_id = ${sqlText(userId)}
      `;

      console.log(
        "[Events List API] Fetching subscriber events with SQL:",
        subscriberEventsSQL,
      );

      const subscriberEventsResult = await pgDb.executeSQL(
        subscriberEventsSQL,
        lakeName,
      );

      subscriberEventIds = (
        (subscriberEventsResult?.data || []) as unknown[]
      ).map((row) => Number((row as Record<string, unknown>).event_id));

      console.log(
        "[Events List API] Subscriber event IDs:",
        subscriberEventIds,
      );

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
     * STEP 5: BUILD FILTERS
     * ============================================================
     */

    const filters: string[] = [];

    if (subscriberEventIds && subscriberEventIds.length > 0) {
      filters.push(`e.id IN (${subscriberEventIds.join(", ")})`);
    }

    if (search) {
      const escaped = search.replace(/'/g, "''");
      filters.push(
        `(LOWER(e.name) LIKE LOWER('%${escaped}%') OR LOWER(COALESCE(e.location, '')) LIKE LOWER('%${escaped}%'))`,
      );
    }

    if (eventName) {
      const escaped = eventName.replace(/'/g, "''");
      filters.push(`LOWER(e.name) LIKE LOWER('%${escaped}%')`);
    }

    if (status) {
      filters.push(`e.status = '${status.replace(/'/g, "''")}'`);
    } else if (!includePast) {
      filters.push(`e.status IN ('Active', 'Upcoming')`);
    }

    if (startDate && endDate) {
      const escapedStart = startDate.replace(/'/g, "''");
      const escapedEnd = endDate.replace(/'/g, "''");
      filters.push(
        `(e.start_date BETWEEN '${escapedStart}' AND '${escapedEnd}' OR e.end_date BETWEEN '${escapedStart}' AND '${escapedEnd}')`,
      );
    }

    const whereClause = filters.length
      ? `WHERE ${filters.join(" AND ")}`
      : "";

    /**
     * ============================================================
     * STEP 6: QUERIES
     * ============================================================
     */

    const dataSQL = `
      SELECT
        e.id,
        e.name,
        e.description,
        e.start_date,
        e.end_date,
        e.location,
        e.sponsors_portal_link,
        e.isFree,
        e.status,
        e.created_at
      FROM "${schema}"."${table}" e
      ${whereClause}
      ORDER BY CAST(e.id AS INTEGER) DESC
      LIMIT ${limit} OFFSET ${offset}
    `;

    const countSQL = `
      SELECT COUNT(*) AS total
      FROM "${schema}"."${table}" e
      ${whereClause}
    `;

    console.log("[Events List API] Data SQL:", dataSQL);
    console.log("[Events List API] Count SQL:", countSQL);

    const [dataResult, countResult] = await Promise.all([
      pgDb.executeSQL(dataSQL, lakeName),
      pgDb.executeSQL(countSQL, lakeName),
    ]);

    const total = Number((countResult?.data?.[0] as any)?.total || 0);

    const events = ((dataResult?.data || []) as unknown[]).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        start_date: r.start_date,
        end_date: r.end_date,
        location: r.location,
        sponsors_portal_link: r.sponsors_portal_link,
        isFree: r.isFree,
        status: r.status,
        created_at: r.created_at,
      };
    });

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
