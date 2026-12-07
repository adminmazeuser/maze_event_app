import { NextRequest, NextResponse } from "next/server";
import { getKamanClient, kdlDeleteRows, kdlInsertRows } from "@/lib/kaman";
import { createTable, getLastInsertedRow, insertIntoKDL, updateInKDL, deleteFromKDL, tableExists, TABLES } from "@/lib/kdl";
import { getToken } from "@/lib/auth";
import { pgDb } from "@/lib/db";
import { decodeJWT } from "@/util";

// Quote a value for SQL: numbers as-is, everything else as an escaped string.
function sqlLiteral(value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
}

export async function POST(request: NextRequest) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      );
    }

    const user = await decodeJWT(token);

    if (user?.role === "admin") {
      return NextResponse.json(
        { error: "Admins already have access to all events" },
        { status: 403 }
      );
    }

    if (!user?.id) {
      return NextResponse.json(
        { error: "User ID not found" },
        { status: 400 }
      );
    }
    // User ids are now UUID strings, so they must be quoted in SQL.
    const sqlUserId = sqlLiteral(user.id);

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
      return NextResponse.json(
        { error: "No events to add or remove" },
        { status: 400 }
      );
    }

    const lakeName = process.env.KDL_LAKEHOUSE || "mazeevents";
    const kaman = getKamanClient(token);

    const subscribed: { id: number; event_id: string }[] = [];
    const removed: string[] = [];
    const skipped: { event_id: string; reason: string }[] = [];

    /**
     * ============================================================
     * ADD: insert new subscriptions
     * ============================================================
     */
    if (uniqueAddIds.length > 0) {
      const addInList = uniqueAddIds
        .map((id) => Number(id))
        .filter((n) => Number.isFinite(n))
        .join(",");

      const eventsCheck = await pgDb.executeSQL(
        `SELECT id FROM "main"."events" WHERE id IN (${addInList})`,
        lakeName
      );
      const validEventIds = new Set(
        ((eventsCheck?.data || []) as any[]).map((r) => String(r.id))
      );

      const existing = await pgDb.executeSQL(
        `SELECT event_id FROM "main"."user_events"
         WHERE user_id = ${sqlUserId} AND event_id IN (${addInList})`,
        lakeName
      );
      const alreadySubscribed = new Set(
        ((existing?.data || []) as any[]).map((r) => String(r.event_id))
      );

      const maxIdResult = await pgDb.executeSQL(
        `SELECT MAX(id) AS max_id FROM "main"."user_events"`,
        lakeName
      );
      let nextId =
        Number((maxIdResult?.data?.[0] as any)?.max_id || 0) + 1;

      const subscribedAt = new Date().toISOString();

      for (const eventId of uniqueAddIds) {
        if (!validEventIds.has(eventId)) {
          skipped.push({ event_id: eventId, reason: "Event not found" });
          continue;
        }
        if (alreadySubscribed.has(eventId)) {
          skipped.push({ event_id: eventId, reason: "Already subscribed" });
          continue;
        }

        await kdlInsertRows(token, lakeName, "main", "user_events", [
          {
            id: nextId,
            user_id: user.id,
            event_id: Number(eventId),
            subscribed_at: subscribedAt,
          },
        ]);
        subscribed.push({ id: nextId, event_id: eventId });
        nextId++;
      }
    }

    /**
     * ============================================================
     * REMOVE: delete unselected subscriptions
     * ============================================================
     */
    if (uniqueRemoveIds.length > 0) {
      const removeInList = uniqueRemoveIds
        .map((id) => Number(id))
        .filter((n) => Number.isFinite(n))
        .join(",");

      const existingForRemove = await pgDb.executeSQL(
        `SELECT event_id FROM "main"."user_events"
         WHERE user_id = ${sqlUserId} AND event_id IN (${removeInList})`,
        lakeName
      );
      const subscribedSet = new Set(
        ((existingForRemove?.data || []) as any[]).map((r) =>
          String(r.event_id)
        )
      );

      for (const eventId of uniqueRemoveIds) {
        if (!subscribedSet.has(eventId)) {
          skipped.push({ event_id: eventId, reason: "Not subscribed" });
          continue;
        }

        await kdlDeleteRows(
          token,
          lakeName,
          "main",
          "user_events",
          `user_id = ${sqlUserId} AND event_id = ${Number(eventId)}`
        );
        removed.push(eventId);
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
      { status: 200 }
    );
  } catch (error: any) {
    console.error("[Subscribe API] Error:", error?.message || error);

    if (error?.status === 401) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      );
    }

    return NextResponse.json(
      { error: "Failed to update subscriptions" },
      { status: 500 }
    );
  }
}
export async function GET(request: NextRequest) {
  try {
    /**
     * ============================================================
     * QUERY PARAMS
     * ============================================================
     */

    const { searchParams } = new URL(request.url);

    const page = Number(
      searchParams.get("page") || 1,
    );

    const limit = Number(
      searchParams.get("limit") || 10,
    );

    const offset = (page - 1) * limit;

    const searchQuery =
      searchParams.get("searchQuery");
    const status =
      searchParams.get("status");

    const startDate =
      searchParams.get("start_date");

    const endDate =
      searchParams.get("end_date");

    /**
     * ============================================================
     * TABLE CONFIG
     * ============================================================
     */

    const lakeName =
      process.env.KDL_LAKEHOUSE || "mazeevents";

    const schema =
     "main";

    const table =
    "events";

    /**
     * ============================================================
     * AUTH
     * ============================================================
     */

    const token = await getToken();

    if (!token) {
      return NextResponse.json(
        {
          error: "Authentication required",
        },
        {
          status: 401,
        },
      );
    }

    const kaman = getKamanClient(token);

    /**
     * ============================================================
     * USER ID
     * ============================================================
     */

    const decoded = decodeJWT(token);

    const userId = decoded?.id;

    if (!userId) {
      return NextResponse.json(
        {
          error: "User ID not found",
        },
        {
          status: 400,
        },
      );
    }

    /**
     * ============================================================
     * FILTERS
     * ============================================================
     */

    const filters: string[] = [];

    if (searchQuery) {
      const safeSearch = searchQuery.replace(/'/g, "''");
      filters.push(`
        (
          LOWER(e.location) LIKE LOWER('%${safeSearch}%')
          OR
          LOWER(e.name) LIKE LOWER('%${safeSearch}%')
        )
      `);
    }

    if (status) {
      filters.push(`
        LOWER(e.status)
        = LOWER('${status.replace(/'/g, "''")}')
      `);
    }

    /**
     * BETWEEN START DATE AND END DATE
     */

    if (startDate && endDate) {
      filters.push(`
        (
          e.start_date BETWEEN '${startDate}' AND '${endDate}'
          OR
          e.end_date BETWEEN '${startDate}' AND '${endDate}'
        )
      `);
    } else if (startDate) {
      filters.push(`
        e.start_date >= '${startDate}'
      `);
    } else if (endDate) {
      filters.push(`
        e.end_date <= '${endDate}'
      `);
    }

    const whereClause =
      filters.length > 0
        ? `WHERE ${filters.join(" AND ")}`
        : "";

    /**
     * ============================================================
     * EVENTS QUERY
     * ============================================================
     */

    const eventsSQL = `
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
        e.created_at,
        ue.user_id,
        ue.subscribed_at
      FROM (
        SELECT *
        FROM "${schema}"."${table}" e
        ${whereClause}
        ORDER BY CAST(e.id AS INTEGER) ASC
        LIMIT ${limit}
        OFFSET ${offset}
      ) e
      LEFT JOIN "${schema}"."user_events" ue
        ON e.id = ue.event_id
        AND ue.user_id = ${sqlLiteral(userId)}
      ORDER BY CAST(e.id AS INTEGER) ASC
    `;

    /**
     * ============================================================
     * COUNT QUERY
     * ============================================================
     */

    const countSQL = `
      SELECT COUNT(*) as total
      FROM "${schema}"."${table}" e
      ${whereClause}
    `;

    console.log(eventsSQL);

    const [eventsResult, countResult] =
      await Promise.all([
        pgDb.executeSQL(
          eventsSQL,
          lakeName,
        ),
        pgDb.executeSQL(
          countSQL,
          lakeName,
        ),
      ]);

    const total = Number(
      (countResult?.data?.[0] as any)?.total || 0,
    );

    /**
     * ============================================================
     * RESPONSE
     * ============================================================
     */

    return NextResponse.json({
      data: eventsResult?.data || [],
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
    console.error(error);

    return NextResponse.json(
      {
        error: "Failed to retrieve events",
        details:
          error?.message || "Unknown error",
      },
      {
        status: error?.status || 500,
      },
    );
  }
}