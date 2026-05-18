import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import {
  createTable,
  insertIntoKDL,
  updateInKDL,
  deleteFromKDL,
  syncTableSchema,
  tableExists,
  TABLES,
  getLastInsertedRow,
} from "@/lib/kdl";
import { getToken, getCachedKamanUser} from "@/lib/auth";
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
    const eventName = searchParams.get("eventName")?.trim() || null;
    const startDate = searchParams.get("startDate")?.trim() || null;
    const endDate = searchParams.get("endDate")?.trim() || null;
    const includePast = searchParams.get("includePast") === "true";

    const eventIdsParam = searchParams.get("eventIds")?.trim() || null;
    const requestedEventIds: number[] = eventIdsParam
      ? eventIdsParam
          .split(",")
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n) && n > 0)
      : [];

  console.log({ page, limit, offset, tier, changed, search, status, includePast, requestedEventIds });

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
      const kamanUser = await getCachedKamanUser(token);
      if (kamanUser) {
        user = {
          id: String(kamanUser.id || ""),
          email: kamanUser.email || "",
          name: kamanUser.name || kamanUser.username || "",
          roles: kamanUser.roles,
        };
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

  console.log({ userId, effectiveRole });

    const kaman = getKamanClient(token || undefined);

    /**
     * ============================================================
     * SUBSCRIBER FLOW: Paginated Sponsors with Event Details
     * ============================================================
     */
   if (effectiveRole === "subscriber" && userId) {

  console.log("Subscriber========================>", userId);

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

    console.log(
      "=============================>",
      subscriberEventsResult,
    );
  } catch (error) {
    console.error(
      "[Sponsors API] Error fetching subscriber events:",
      error,
    );

    throw error;
  }

  const subscribedEventIds = ((subscriberEventsResult?.data || []) as unknown[]).map(
    (row) => {
      const rowData = row as Record<string, unknown>;
      return Number(rowData.event_id);
    },
  );

  console.log(
    "[Sponsors API] Subscriber event IDs:",
    subscribedEventIds,
  );

  // If the caller passed `eventIds`, intersect with the subscriber's
  // subscriptions so a subscriber can never query events they don't own.
  const effectiveEventIds = requestedEventIds.length
    ? subscribedEventIds.filter((id) => requestedEventIds.includes(id))
    : subscribedEventIds;

  // Return empty if subscriber has no matching events
  if (effectiveEventIds.length === 0) {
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

  // Step 2: Get paginated events for subscriber's events, including those without sponsors
  const eventIdPlaceholders = effectiveEventIds.join(", ");

  const filters: string[] = [
    `e.id IN (${eventIdPlaceholders})`,
  ];

  // When `includePast` is false, exclude Completed events. An explicit
  // `status` filter (if set) takes precedence below.
  if (!includePast && !status) {
    filters.push(`e.status IN ('Active', 'Upcoming')`);
  }

  // Sponsor Tier Filter
  if (tier) {
    filters.push(
      `(LOWER(COALESCE(t.tier_name, s.tier)) LIKE LOWER('%${tier.replace(/'/g, "''")}%') OR s.id IS NULL)`
    );
  }

  // Sponsor Changed Filter
  if (changed !== null) {
    filters.push(
      `(s.changed = ${changed ? "true" : "false"} OR s.id IS NULL)`
    );
  }

  // Event Status Filter
  if (status) {
    filters.push(
      `LOWER(e.status) = LOWER('${status.replace(/'/g, "''")}')`
    );
  }

  // Event Name Filter
  if (eventName) {
    filters.push(
      `LOWER(e.name) LIKE LOWER('%${eventName.replace(/'/g, "''")}%')`
    );
  }

  // Subscriber search → sponsor name only.
  if (search) {
    const escaped = search.replace(/'/g, "''");
    filters.push(`LOWER(COALESCE(s.name, '')) LIKE LOWER('%${escaped}%')`);
  }

  // Event Date Range Filter
  if (startDate && endDate) {
    filters.push(`
      (
        e.start_date BETWEEN '${startDate}' AND '${endDate}'
        OR
        e.end_date BETWEEN '${startDate}' AND '${endDate}'
      )
    `);
  }

  const whereClause = filters.length
    ? `WHERE ${filters.join(" AND ")}`
    : "";

  const sponsorsCountSQL = `
    SELECT COUNT(DISTINCT s.id) AS total
    FROM "${schema}"."${table}" e

    LEFT JOIN "${schema}"."sponsors" s
      ON e.id = s.event_id

    LEFT JOIN "${schema}"."mapping_tier_name" m
      ON m.found_name = s.tier

    LEFT JOIN "${schema}"."tiers" t
      ON t.id = m.tier_id

    ${whereClause}
  `;

  const sponsorsDataSQL = `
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

    FROM "${schema}"."${table}" e

    LEFT JOIN "${schema}"."sponsors" s
      ON e.id = s.event_id

    LEFT JOIN "${schema}"."mapping_tier_name" m
      ON m.found_name = s.tier

    LEFT JOIN "${schema}"."tiers" t
      ON t.id = m.tier_id

    ${whereClause}

    ORDER BY e.id DESC, s.id DESC
    LIMIT ${limit}
    OFFSET ${offset}
  `;

  console.log(
    "[Sponsors API] Sponsors count SQL:",
    sponsorsCountSQL,
  );

  console.log(
    "[Sponsors API] Sponsors data SQL:",
    sponsorsDataSQL,
  );

  let sponsorsCountResult;
  let sponsorsDataResult;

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

    console.error(
      "[Sponsors API] Error details:",
      {
        message: error?.message,
        status: error?.status,
        body: error?.body,
      },
    );

    throw error;
  }

  const totalSponsors = Number(
    (sponsorsCountResult?.data?.[0] as any)?.total || 0,
  );

  const sponsors = ((sponsorsDataResult?.data || []) as unknown[]).map(
    (row) => row as Record<string, unknown>,
  );

  console.log(
    "[Sponsors API] Sponsors count:",
    sponsors.length,
    "page:",
    page,
  );

  // Step 3: Build response
  const responseData = sponsors.map((sponsor) => ({
    id: sponsor.id,
    user_id: userId,

    name: sponsor.name,

    tier:
      (sponsor.canonical_tier as string | null) ??
      sponsor.raw_tier,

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

    if (requestedEventIds.length) {
      eventFilters.push(`e.id IN (${requestedEventIds.join(", ")})`);
    }

    // Admin search → sponsor name OR sponsor tier OR event name, and also
    // keep events that have no sponsors at all (so admins can find empty
    // events while searching).
    if (search) {
      const escapedSearch = search.replace(/'/g, "''");
      eventFilters.push(`(
        LOWER(e.name) LIKE LOWER('%${escapedSearch}%')
        OR LOWER(COALESCE(e.location, '')) LIKE LOWER('%${escapedSearch}%')
        OR EXISTS (
          SELECT 1 FROM "${schema}"."sponsors" s
          WHERE s.event_id = e.id
            AND (
              LOWER(COALESCE(s.name, '')) LIKE LOWER('%${escapedSearch}%')
              OR LOWER(COALESCE(s.tier, '')) LIKE LOWER('%${escapedSearch}%')
            )
        )
        OR NOT EXISTS (
          SELECT 1 FROM "${schema}"."sponsors" s WHERE s.event_id = e.id
        )
      )`);
    }

    if (status) {
      eventFilters.push(`e.status = '${status}'`);
    } else if (!includePast) {
      eventFilters.push(`e.status IN ('Active', 'Upcoming')`);
    }

    if (startDate && endDate) {
      const escapedStart = startDate.replace(/'/g, "''");
      const escapedEnd = endDate.replace(/'/g, "''");
      eventFilters.push(
        `(e.start_date BETWEEN '${escapedStart}' AND '${escapedEnd}' OR e.end_date BETWEEN '${escapedStart}' AND '${escapedEnd}')`,
      );
    }

    const whereClause = eventFilters.length
      ? `WHERE ${eventFilters.join(" AND ")}`
      : "";

    // Paginate at the SQL level: first restrict to the page of events,
    // then join user_events and sponsors only for that page. Without the
    // inner CTE we'd ship the whole events x sponsors x user_events
    // product across the wire on every page change.
    const dataSQL = `
      WITH page_events AS (
        SELECT e.*
        FROM "${schema}"."${table}" e
        ${whereClause}
        ORDER BY CAST(e.id AS INTEGER) DESC
        LIMIT ${limit} OFFSET ${offset}
      )
      SELECT
        pe.*,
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
      FROM page_events pe
      LEFT JOIN "${schema}"."user_events" ue
        ON pe.id = ue.event_id
      LEFT JOIN "${schema}"."sponsors" s
        ON pe.id = s.event_id
      ORDER BY CAST(pe.id AS INTEGER) DESC
    `;

    const countSQL = `
      SELECT COUNT(*) AS total
      FROM "${schema}"."${table}" e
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

    const paginatedEvents = Array.from(eventsMap.values());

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
    const body = (await request.json());

    if (!body.name || !body.start_date || !body.end_date || !body.status) {
      return NextResponse.json({ error: "Missing required fields (name, start_date, end_date, status)" }, { status: 400 });
    }

    const token:any = await getToken();
    const kaman = getKamanClient(token);

    const existingEvent = await kaman.kdl.query({
      lakeName: process.env.KDL_LAKEHOUSE || "mazeevents",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `name = '${body.name.replace(/'/g, "''")}'`,
    });

    if (existingEvent.data.length > 0) {
      return NextResponse.json({ error: "Event name must be unique" }, { status: 400 });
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
      const lastRow = await getLastInsertedRow(token, lakehouse, "events", "main");
      console.log("==========lastrow==============");
      console.log(lastRow);
      console.log("==========lastrow==============");

      
      const lastIdRaw = lastRow?.id;
      const lastId = typeof lastIdRaw === "number" ? lastIdRaw : Number(lastIdRaw || 0);
      const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;

      const valueData = {
        name: body.name,
        description: body.description,
        start_date: body.start_date,
        end_date: body.end_date,
        location: body.location,
        sponsors_portal_link: body.sponsors_portal_link,
        status: body.status,
        created_at: new Date().toISOString(),
        isFree: body.isFree ?? true,
        id: nextId,

      };

      console.log(" Creating value:", valueData);
      const result = await insertIntoKDL(token, "events", [valueData]);
      console.log(" Insert result:", result);

      return NextResponse.json({valueData:valueData,insertResult:result}, { status: 201 });
    } catch (error) {
      console.error("[User] KDL insert error:", error);
      return NextResponse.json(
        { error: "Failed to create category value" },
        { status: 500 },
      );
    }

  } catch (error) {
    console.error("Error creating event:", error);
    return NextResponse.json({ error: "Failed to create event" }, { status: 500 });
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
