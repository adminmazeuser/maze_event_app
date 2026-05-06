import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { TABLES } from "@/lib/kdl";
import { getToken, getUserDataFromCookie } from "@/lib/auth";
import { decodeJWT } from "@/util";

const EVENTS_TABLE = TABLES.find((t) => t.table_name === "events");

const lakeName = process.env.KDL_LAKEHOUSE || "mazeevents";
const schema = EVENTS_TABLE?.schema_name || "main";
const table = EVENTS_TABLE?.table_name || "events";

export async function GET(request: NextRequest) {
  try {
    console.log("\n================ GET EVENTS-WITH-SPONSORS API ================");

    /**
     * ============================================================
     * STEP 1: QUERY PARAMS
     * ============================================================
     */
    const { searchParams } = new URL(request.url);
    const page = Number(searchParams.get("page") || 1);
    const limit = Number(searchParams.get("limit") || 10);
    const offset = (page - 1) * limit;
    const roleParam = searchParams.get("role");

    /**
     * ============================================================
     * STEP 2: AUTH
     * ============================================================
     */
    const token = await getToken();

    let user: any = null;
    let userId: string | number | null = null;
    let effectiveRole: "admin" | "subscriber" | "public" = "public";

    if (token) {
      user = getUserDataFromCookie();

      if (!user) {
        try {
          const kamanUser = await getKamanClient(token).users.getCurrentUser() as any;
          user = {
            id: String(kamanUser.id || kamanUser.sub || ""),
            roles: Array.isArray(kamanUser.roles) ? kamanUser.roles : [],
          };
        } catch (e) {
          console.error("Failed to fetch user:", e);
        }
      }

      const decoded = decodeJWT(token);
      userId = decoded?.id;

      const roles: string[] = user?.roles?.map((r: any) => r.name) || [];
      const isAdmin = roles.includes("Admin") || roles.includes("Client Administrator");
      const isSubscriber = roles.includes("Subscriber");

      /**
       * ============================================================
       * STEP 3: EFFECTIVE ROLE
       * ============================================================
       */
      if (roleParam) {
        switch (roleParam) {
          case "admin":
          case "Client Administrator":
            if (!isAdmin) {
              return NextResponse.json({ error: "Admin access denied" }, { status: 403 });
            }
            effectiveRole = "admin";
            break;

          case "subscriber":
            if (!isSubscriber) {
              return NextResponse.json({ error: "Subscriber access denied" }, { status: 403 });
            }
            effectiveRole = "subscriber";
            break;

          default:
            return NextResponse.json({ error: `Invalid role '${roleParam}'` }, { status: 400 });
        }
      }
    }

    console.log({ userId, effectiveRole });

    /**
     * ============================================================
     * STEP 4: EVENTS QUERY (same logic as /api/events)
     * ============================================================
     */
    let whereClause = "";
    if (roleParam && effectiveRole === "subscriber" && userId) {
      whereClause = `WHERE ue.user_id = ${userId}`;
    }

    const baseQuery = `
      FROM "${schema}"."${table}" e
      LEFT JOIN "${schema}"."user_events" ue
        ON e.id = ue.event_id
      ${whereClause}
    `;

    const dataSQL = `
      SELECT DISTINCT ON (e.id)
        e.*,
        ue.user_id,
        ue.subscribed_at
      ${baseQuery}
      ORDER BY e.id, e.created_at DESC
      LIMIT ${limit}
      OFFSET ${offset}
    `;

    const countSQL = `
      SELECT COUNT(DISTINCT e.id) AS total
      ${baseQuery}
    `;

    const kaman = getKamanClient(token || undefined);

    const [eventsResult, totalResult] = await Promise.all([
      kaman.kdl.executeSQL(dataSQL, lakeName),
      kaman.kdl.executeSQL(countSQL, lakeName),
    ]);

    const total = Number((totalResult?.data?.[0] as any)?.total || 0);
    const events: any = eventsResult?.data || [];

    /**
     * ============================================================
     * STEP 5: FETCH SPONSORS FOR THOSE EVENTS
     * ============================================================
     */
    let sponsors: any[] = [];

    if (events.length > 0) {
      const eventIds = [...new Set(events.map((e: any) => String(e.id)))];
      const idList = eventIds.map((id) => `'${id}'`).join(", ");

      try {
        const sponsorsResult = await kaman.kdl.executeSQL(
  `
  SELECT DISTINCT ON (
    s.event_id,
    COALESCE(s.mapped_sponsor_name, s.name)
  )
    s.id,
    s.event_id,
    s.name,
    s.logo_url,
    s.tier,
    s.website_url,
    s.changed,
    s."linkdinUrl",
    s."contactEmail",
    s.mapped_sponsor_name,
    s.created_at,
    s.updated_at,

    e.name AS event_name,
    e.location,
    e.start_date,
    e.end_date,

    ue.user_id,
    ue.subscribed_at

  FROM "main"."sponsors" s

  INNER JOIN "main"."events" e
    ON CAST(s.event_id AS VARCHAR) = CAST(e.id AS VARCHAR)

  INNER JOIN "main"."user_events" ue
    ON CAST(ue.event_id AS VARCHAR) = CAST(e.id AS VARCHAR)

  WHERE ue.user_id = ${userId}

  ORDER BY
    s.event_id,
    COALESCE(s.mapped_sponsor_name, s.name),
    (s.mapped_sponsor_name IS NOT NULL) DESC,
    s.created_at DESC
  `,
  lakeName
);
        sponsors = sponsorsResult?.data || [];
      } catch (e: any) {
        console.log("Sponsors fetch failed (table may not exist):", e?.message);
      }
    }

    console.log(`Events: ${events.length}, Sponsors: ${sponsors.length}`);

    /**
     * ============================================================
     * STEP 6: RESPONSE
     * ============================================================
     */
    return NextResponse.json({
      // data: events,
      sponsors,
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
    console.error("Error in events-with-sponsors:", error);
    return NextResponse.json(
      {
        error: error?.status === 401 ? "Authentication required" : "Failed to retrieve data",
        details: error?.message || "Unknown error",
      },
      { status: error?.status || 500 }
    );
  }
}
