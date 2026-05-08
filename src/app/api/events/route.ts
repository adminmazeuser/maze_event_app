import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import {
  createTable,
  insertIntoKDL,
  updateInKDL,
  deleteFromKDL,
  tableExists,
  TABLES,
} from "@/lib/kdl";
import { getToken, getCurrentUser, getUserDataFromCookie } from "@/lib/auth";
import { decodeJWT } from "@/util";

const EVENTS_TABLE = TABLES.find((table) => table.table_name === "events");

const quoteSQLString = (value: string | number | null | undefined) => {
  if (value === null || value === undefined) {
    return "NULL";
  }

  return `'${String(value).replace(/'/g, "''")}'`;
};

// GET: Retrieve all events
export async function GET(request: NextRequest) {
  try {
    console.log("\n================ GET EVENTS API ================");

    /**
     * ============================================================
     * STEP 1: QUERY PARAMS
     * ============================================================
     */

    const { searchParams } = new URL(request.url);

    const page = Number(searchParams.get("page") || 1);
    const limit = Number(searchParams.get("limit") || 10);
    const offset = (page - 1) * limit;

    const tier = searchParams.get("tier");
    const changedParam = searchParams.get("changed");
    const search = searchParams.get("search")?.trim() || null;
    const statusParam = searchParams.get("status")?.trim() || null;

    const ALLOWED_STATUSES = ["Active", "Upcoming", "Completed"];
    const status =
      statusParam && ALLOWED_STATUSES.includes(statusParam) ? statusParam : null;

    const changed =
      changedParam?.toLowerCase() === "true"
        ? true
        : changedParam?.toLowerCase() === "false"
          ? false
          : null;

    console.log({
      page,
      limit,
      offset,
      tier,
      changed,
      search,
      status,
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
    console.log("Token===============>", token);

    let user: any = null;
    let userId: string | number | null = null;
    let effectiveRole: "admin" | "subscriber" | "public" = "public";

    if (token) {
      // Try cookie first

      // Fallback to API

      try {
        const kamanUser = (await getKamanClient(
          token,
        ).users.getCurrentUser()) as any;
        console.log("kamanuser=====================>", kamanUser);
        user = {
          id: String(kamanUser.id || kamanUser.sub || ""),
          email: kamanUser.email || "",
          name:
            kamanUser.name || kamanUser.username || kamanUser.firstName || "",
          roles: Array.isArray(kamanUser.roles) ? kamanUser.roles : [],
        };
      } catch (e) {
        console.error("Failed to fetch user:", e);
      }

      const decoded = decodeJWT(token);

      userId = decoded?.id;

      const roles: string[] = user?.roles?.map((r: any) => r.name) || [];

      const isAdmin =
        roles.includes("Admin") || roles.includes("Client Administrator");

      const isSubscriber = roles.includes("Subscriber");

      /**
       * ============================================================
       * STEP 4: EFFECTIVE ROLE (derived from kaman roles)
       * ============================================================
       */

      if (isAdmin) {
        effectiveRole = "admin";
      } else if (isSubscriber) {
        effectiveRole = "subscriber";
      }
    }

    console.log({
      userId,
      effectiveRole,
    });

    const kaman = getKamanClient(token || undefined);

    /**
     * ============================================================
     * SUBSCRIBER FLOW: Paginated Sponsors with Event Details
     * ============================================================
     */
    if (effectiveRole === "subscriber" && userId) {

      console.log("Subscriber========================>")
      console.log(userId)
      // Step 1: Fetch subscriber's event IDs
      const subscriberEventsSQL = `
        SELECT DISTINCT event_id
        FROM "${schema}"."user_events"
        WHERE user_id = ${userId}
      `;

      console.log(
        "[Sponsors API] Fetching subscriber events with SQL:",
        subscriberEventsSQL,
      );

      let subscriberEventsResult;
      try {
        subscriberEventsResult = await kaman.kdl.executeSQL(
          subscriberEventsSQL,
          lakeName,
        );
        console.log("=============================>",subscriberEventsResult)
      } catch (error) {
        console.error(
          "[Sponsors API] Error fetching subscriber events:",
          error,
        );
        throw error;
      }

      const eventIds = ((subscriberEventsResult?.data || []) as unknown[]).map(
        (row) => {
          const rowData = row as Record<string, unknown>;
          return Number(rowData.event_id);
        },
      );

      console.log("[Sponsors API] Subscriber event IDs:", eventIds);

      // Return empty if subscriber has no subscribed events
      if (eventIds.length === 0) {
        return NextResponse.json({
          data: [],
          pagination: {
            page,
            limit,
            total: 0,
            totalPages: 0,
          },
        });
      }

      // Step 2: Get paginated sponsors for subscriber's events
      const eventIdPlaceholders = eventIds.join(", ");

      const filters: string[] = [
        `s.event_id IN (${eventIdPlaceholders})`,
      ];

      if (tier) {
        filters.push(`LOWER(s.tier) LIKE LOWER('%${tier.replace(/'/g, "''")}%')`);
      }

      if (changed !== null) {
        filters.push(`s.changed = ${changed ? "true" : "false"}`);
      }

      const whereClause = filters.length
        ? `WHERE ${filters.join(" AND ")}`
        : "";

      const sponsorsCountSQL = `
        SELECT COUNT(*) AS total
        FROM "${schema}"."sponsors" s
        ${whereClause}
      `;

      const sponsorsDataSQL = `
        SELECT
          s.id,
          s.event_id,
          s.name,
          s.logo_url,
          s.tier AS raw_tier,
          t.tier_name AS canonical_tier,
          s.website_url,
          s.changed,
          s.created_at,
          s.updated_at
        FROM "${schema}"."sponsors" s
        LEFT JOIN "${schema}"."mapping_tier_name" m
          ON m.found_name = s.tier
        LEFT JOIN "${schema}"."tiers" t
          ON t.id = m.tier_id
        ${whereClause}
        ORDER BY s.event_id DESC, s.id DESC
        LIMIT ${limit}
        OFFSET ${offset}
      `;

      console.log("[Sponsors API] Sponsors count SQL:", sponsorsCountSQL);
      console.log("[Sponsors API] Sponsors data SQL:", sponsorsDataSQL);

      let sponsorsCountResult, sponsorsDataResult;
      try {
        [sponsorsCountResult, sponsorsDataResult] = await Promise.all([
          kaman.kdl.executeSQL(sponsorsCountSQL, lakeName),
          kaman.kdl.executeSQL(sponsorsDataSQL, lakeName),
        ]);
      } catch (error: any) {
        console.error(
          "[Sponsors API] Error executing sponsors queries:",
          error,
        );
        console.error("[Sponsors API] Error details:", {
          message: error?.message,
          status: error?.status,
          body: error?.body,
        });
        throw error;
      }

      const totalSponsors = Number((sponsorsCountResult?.data?.[0] as any)?.total || 0);
      const sponsors = ((sponsorsDataResult?.data || []) as unknown[]).map(
        (row) => row as Record<string, unknown>,
      );

      console.log("[Sponsors API] Sponsors count:", sponsors.length);
      console.log("[Sponsors API] Page:", page);

      // Step 3: Fetch related events for these sponsors
      const sponsorEventIds = sponsors.map((s) => String(s.event_id));
      const eventsForSponsorsSQL = `
        SELECT
          id,
          name,
          description,
          start_date,
          end_date,
          location,
          status
        FROM "${schema}"."${table}"
        WHERE id IN (${sponsorEventIds.map((id) => quoteSQLString(id)).join(", ")})
      `;

      const eventsForSponsorsResult = await kaman.kdl.executeSQL(
        eventsForSponsorsSQL,
        lakeName,
      );

      // Build event map for lookup
      const eventMap = new Map<string, Record<string, unknown>>();
      ((eventsForSponsorsResult?.data || []) as unknown[]).forEach((row) => {
        const rowData = row as Record<string, unknown>;
        eventMap.set(String(rowData.id), rowData);
      });

      // Step 4: Build response with sponsors and nested events
      const responseData = sponsors.map((sponsor) => ({
        id: sponsor.id,
        user_id: userId, // add subscriber user id
        name: sponsor.name,
        tier: (sponsor.canonical_tier as string | null) ?? sponsor.raw_tier,
        logo_url: sponsor.logo_url,
        website_url: sponsor.website_url,
        changed: sponsor.changed,
        created_at: sponsor.created_at,
        updated_at: sponsor.updated_at,
        event: {
          ...(eventMap.get(String(sponsor.event_id)) || {}),
          user_id: userId, // add user_id inside event object
        },
      }));

      return NextResponse.json({
        data: responseData,
        pagination: {
          page,
          limit,
          total: totalSponsors,
          totalPages: Math.ceil(totalSponsors / limit),
        },
      });
    }

    /**
     * ============================================================
     * ADMIN/PUBLIC FLOW: Events with Nested Sponsors
     * ============================================================
     */

    const eventFilters: string[] = [];

    if (search) {
      const escapedSearch = search.replace(/'/g, "''");
      eventFilters.push(
        `(LOWER(e.name) LIKE LOWER('%${escapedSearch}%') OR LOWER(e.location) LIKE LOWER('%${escapedSearch}%'))`,
      );
    }

    if (status) {
      eventFilters.push(`e.status = '${status}'`);
    }

    const whereClause = eventFilters.length
      ? `WHERE ${eventFilters.join(" AND ")}`
      : "";

    const dataSQL = `
      SELECT
        e.*,
        ue.user_id,
        ue.subscribed_at,
        s.id as sponsor_id,
        s.name as sponsor_name,
        s.logo_url,
        s.tier,
        s.website_url,
        s.changed as sponsor_changed,
        s.created_at as sponsor_created_at,
        s.updated_at as sponsor_updated_at
      FROM "${schema}"."${table}" e
      LEFT JOIN "${schema}"."user_events" ue
        ON e.id = ue.event_id
      LEFT JOIN "${schema}"."sponsors" s
        ON e.id = s.event_id
      ${whereClause}
      ORDER BY CAST(e.id AS INTEGER) DESC
    `;

    const countSQL = `
      SELECT COUNT(DISTINCT e.id) AS total
      FROM "${schema}"."${table}" e
      LEFT JOIN "${schema}"."user_events" ue
        ON e.id = ue.event_id
      ${whereClause}
    `;

    const [result, totalResult] = await Promise.all([
      kaman.kdl.executeSQL(dataSQL, lakeName),
      kaman.kdl.executeSQL(countSQL, lakeName),
    ]);

    const total = Number((totalResult?.data?.[0] as any)?.total || 0);

    const eventsMap = new Map<
      string,
      {
        id: unknown;
        name: unknown;
        description: unknown;
        start_date: unknown;
        end_date: unknown;
        location: unknown;
        sponsors_portal_link: unknown;
        isFree: unknown;
        status: unknown;
        created_at: unknown;
        user_id: unknown;
        subscribed_at: unknown;
        sponsors: Array<{
          id: unknown;
          name: unknown;
          logo_url: unknown;
          tier: unknown;
          website_url: unknown;
          changed: unknown;
          created_at: unknown;
          updated_at: unknown;
        }>;
      }
    >();

    ((result?.data || []) as unknown[]).forEach((row) => {
      const rowData = row as Record<string, unknown>;
      const eventId = String(rowData.id);

      if (!eventsMap.has(eventId)) {
        eventsMap.set(eventId, {
          id: rowData.id,
          name: rowData.name,
          description: rowData.description,
          start_date: rowData.start_date,
          end_date: rowData.end_date,
          location: rowData.location,
          sponsors_portal_link: rowData.sponsors_portal_link,
          isFree: rowData.isFree,
          status: rowData.status,
          created_at: rowData.created_at,
          user_id: rowData.user_id,
          subscribed_at: rowData.subscribed_at,
          sponsors: [],
        });
      }

      if (rowData.sponsor_id) {
        const event = eventsMap.get(eventId);
        if (event) {
          event.sponsors.push({
            id: rowData.sponsor_id,
            name: rowData.sponsor_name,
            logo_url: rowData.logo_url,
            tier: rowData.tier,
            website_url: rowData.website_url,
            changed: rowData.sponsor_changed,
            created_at: rowData.sponsor_created_at,
            updated_at: rowData.sponsor_updated_at,
          });
        }
      }
    });

    const allEvents = Array.from(eventsMap.values());
    const paginatedEvents = allEvents.slice(offset, offset + limit);

    return NextResponse.json({
      data: paginatedEvents,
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
    console.error("\n================ GET EVENTS ERROR ================");

    console.error(error);

    return NextResponse.json(
      {
        error:
          error?.status === 401
            ? "Authentication required"
            : "Failed to retrieve events",
        details: error?.message || "Unknown error",
      },
      {
        status: error?.status || 500,
      },
    );
  }
}

// POST: Create a new event
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body.name || !body.start_date || !body.end_date || !body.status) {
      return NextResponse.json(
        {
          error: "Missing required fields (name, start_date, end_date, status)",
        },
        { status: 400 },
      );
    }

    const token: any = await getToken();
    console.log(token, "===================token");

    const kaman = getKamanClient(token);
    console.log("=================>kaman==========", kaman);
    const existingEvent = await kaman.kdl.query({
      lakeName: process.env.KDL_LAKEHOUSE || "mazeevents",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `name = '${body.name.replace(/'/g, "''")}'`,
    });

    if (existingEvent.data.length > 0) {
      return NextResponse.json(
        { error: "Event name must be unique" },
        { status: 400 },
      );
    }
    try {
      // Check if category_values table exists, create if not
      const exists = await tableExists(token, "main", "events");
      if (!exists) {
        console.log(" Table doesn't exist, creating...");
        const tableDefinition = TABLES.find((t) => t.table_name === "events");
        if (tableDefinition) {
          await createTable(token, tableDefinition);
          console.log(" Table created successfully");
        }
      }
      const lakehouse = process.env.KDL_LAKEHOUSE || "mazeevents";
      const eventsSchema = EVENTS_TABLE?.schema_name || "main";
      const eventsTable = EVENTS_TABLE?.table_name || "events";

      // Pull all existing ids and compute the next available one in JS.
      // Casting to INTEGER makes this robust whether the column is stored
      // as VARCHAR (legacy data) or INTEGER (new schema). Doing the
      // uniqueness check in code also guards against KDL upserting on a
      // colliding id.
      const allIdsSQL = `
        SELECT CAST(id AS INTEGER) AS id_int
        FROM "${eventsSchema}"."${eventsTable}"
      `;
      const allIdsResult = await kaman.kdl.executeSQL(allIdsSQL, lakehouse);
      const existingIds = new Set<number>(
        ((allIdsResult?.data || []) as unknown[])
          .map((row) => {
            const r = row as Record<string, unknown>;
            const n = Number(r.id_int);
            return Number.isFinite(n) ? n : null;
          })
          .filter((n): n is number => n !== null)
      );

      const maxId = existingIds.size === 0 ? 0 : Math.max(...existingIds);
      let nextId = maxId + 1;
      while (existingIds.has(nextId)) {
        nextId += 1;
      }

      console.log(
        "[Events POST] computed nextId:",
        nextId,
        "(existing count=",
        existingIds.size,
        ", max=",
        maxId,
        ")"
      );

      const valueData = {
        id: nextId,
        name: body.name,
        description: body.description,
        start_date: body.start_date,
        end_date: body.end_date,
        location: body.location,
        sponsors_portal_link: body.sponsors_portal_link,
        status: body.status,
        created_at: new Date().toISOString(),
        isFree: body.isFree ?? true,
      };

      console.log(" Creating value:", valueData);
      const result = await insertIntoKDL(token, "events", [valueData]);
      console.log(" Insert result:", result);

      return NextResponse.json(result, { status: 201 });
    } catch (error) {
      console.error("[User] KDL insert error:", error);
      return NextResponse.json(
        { error: "Failed to create category value" },
        { status: 500 },
      );
    }
  } catch (error) {
    console.error("Error creating event:", error);
    return NextResponse.json(
      { error: "Failed to create event" },
      { status: 500 },
    );
  }
}

// PUT: Update an existing event
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();

    // Validate required fields
    if (
      !body.id ||
      !body.name ||
      !body.start_date ||
      !body.end_date ||
      !body.status
    ) {
      return NextResponse.json(
        {
          error:
            "Missing required fields (id, name, start_date, end_date, status)",
        },
        { status: 400 },
      );
    }

    const token:any = await getToken();
    const kaman = getKamanClient(token);

    const eventId = Number(body.id);
    if (!Number.isFinite(eventId)) {
      return NextResponse.json({ error: "Invalid event id" }, { status: 400 });
    }

    // Check if the event exists
    const existingEvent = await kaman.kdl.query({
      lakeName: process.env.KDL_LAKEHOUSE || "mazeevents",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `id = ${eventId}`,
    });

    if (existingEvent.data.length === 0) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Update the event
    const success = await updateInKDL(
      token as string,
      "events",
      {
        name: body.name,
        description: body.description,
        start_date: body.start_date,
        end_date: body.end_date,
        location: body.location,
        sponsors_portal_link: body.sponsors_portal_link,
        status: body.status,
        isFree: body.isFree,
      },
      `id = ${eventId}`,
    );

    if (!success) {
      return NextResponse.json(
        { error: "Failed to update event" },
        { status: 500 },
      );
    }

    return NextResponse.json({ message: "Event updated successfully" });
  } catch (error) {
    console.error("Error updating event:", error);
    return NextResponse.json(
      { error: "Failed to update event" },
      { status: 500 },
    );
  }
}

// DELETE: Delete an event
export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const idParam = searchParams.get("id");

    // Validate the ID parameter
    if (!idParam) {
      return NextResponse.json(
        { error: "Event ID is required" },
        { status: 400 },
      );
    }

    const eventId = Number(idParam);
    if (!Number.isFinite(eventId)) {
      return NextResponse.json({ error: "Invalid event id" }, { status: 400 });
    }

    const token:any = await getToken();
    const kaman = getKamanClient(token);

    // Check if the event exists
    const existingEvent = await kaman.kdl.query({
      lakeName: process.env.KDL_LAKEHOUSE || "mazeevents",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `id = ${eventId}`,
    });

    if (existingEvent.data.length === 0) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Delete the event
    const success = await deleteFromKDL(
      token as string,
      "events",
      `id = ${eventId}`,
    );

    if (!success) {
      return NextResponse.json(
        { error: "Failed to delete event" },
        { status: 500 },
      );
    }

    return NextResponse.json({ message: "Event deleted successfully" });
  } catch (error) {
    console.error("Error deleting event:", error);
    return NextResponse.json(
      { error: "Failed to delete event" },
      { status: 500 },
    );
  }
}
