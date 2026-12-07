import { NextRequest, NextResponse } from "next/server";
import { pgCreateTable, pgDb, pgDelete, pgGetLastInsertedRow, pgInsert, pgTableExists, pgUpdate, sqlText } from "@/lib/db";
import { getKamanClient } from "@/lib/kaman";
import { TABLES } from "@/lib/kdl";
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
    console.log(
      "\n================ GET EVENTS API ================"
    );

    // ============================================================
    // HELPERS
    // ============================================================

    const escapeSql = (
      value: string
    ) => value.replace(/'/g, "''");

    // ============================================================
    // QUERY PARAMS
    // ============================================================

    const { searchParams } =
      new URL(request.url);

    const page = Math.max(
      1,
      Number(
        searchParams.get("page") || 1
      )
    );

    const limit = Math.min(
      100,
      Math.max(
        1,
        Number(
          searchParams.get(
            "limit"
          ) || 10
        )
      )
    );

    const offset =
      (page - 1) * limit;

    const tier =
      searchParams
        .get("tier")
        ?.trim() || null;

    const changedParam =
      searchParams.get(
        "changed"
      );

    const search =
      searchParams
        .get("search")
        ?.trim() || null;

    const statusParam =
      searchParams
        .get("status")
        ?.trim() || null;

    const eventName =
      searchParams
        .get("eventName")
        ?.trim() || null;

    const startDate =
      searchParams
        .get("startDate")
        ?.trim() || null;

    const endDate =
      searchParams
        .get("endDate")
        ?.trim() || null;

    const includePast =
      searchParams.get(
        "includePast"
      ) === "true";

    const eventIdsParam =
      searchParams
        .get("eventIds")
        ?.trim() || null;

    const requestedEventIds: number[] =
      eventIdsParam
        ? eventIdsParam
            .split(",")
            .map((s) =>
              Number(s.trim())
            )
            .filter(
              (n) =>
                Number.isFinite(
                  n
                ) && n > 0
            )
        : [];

    const ALLOWED_STATUSES =
      [
        "Active",
        "Upcoming",
        "Completed",
      ];

    const status =
      statusParam &&
      ALLOWED_STATUSES.includes(
        statusParam
      )
        ? statusParam
        : null;

    const changed =
      changedParam?.toLowerCase() ===
      "true"
        ? true
        : changedParam?.toLowerCase() ===
            "false"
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
      includePast,
      requestedEventIds,
    });

    // ============================================================
    // TABLE CONFIG
    // ============================================================

    const lakeName =
      process.env
        .KDL_LAKEHOUSE ||
      "mazeevents";

    const schema =
      EVENTS_TABLE
        ?.schema_name ||
      "main";

    const table =
      EVENTS_TABLE
        ?.table_name ||
      "events";

    // ============================================================
    // AUTH
    // ============================================================

    const token =
      await getToken();

    let user: any = null;

    let userId:
      | string
      | number
      | null = null;

    let effectiveRole:
      | "admin"
      | "subscriber"
      | "public" =
      "public";

    if (token) {
      const kamanUser =
        await getCachedKamanUser(
          token
        );

        console.log("======================kaman User======================")
        console.log(kamanUser)
        console.log("======================kaman User======================")

      if (kamanUser) {
        user = {
          id: String(
            kamanUser.id || ""
          ),
          email:
            kamanUser.email || "",
          name:
            kamanUser.name ||
            kamanUser.username ||
            "",
          roles:
            kamanUser.roles,
        };
      }

      const decoded =
        decodeJWT(token);

      userId =
        decoded?.id || null;

      const roles: string[] =
        user?.roles?.map(
          (r: any) => r.name
        ) || [];

      const roleSet =
        new Set(roles);

      if (
        roleSet.has(
          "Admin"
        ) ||
        roleSet.has(
          "Client Administrator"
        )
      ) {
        effectiveRole =
          "admin";
      } else if (
        roleSet.has(
          "Subscriber"
        )
      ) {
        effectiveRole =
          "subscriber";
      }
    }

    console.log({
      userId,
      effectiveRole,
    });

    // ============================================================
    // KAMAN CLIENT
    // ============================================================

    const kaman =
      getKamanClient(
        token || undefined
      );

    // ============================================================
    // SUBSCRIBER FLOW
    // ============================================================

    if (
      effectiveRole ===
        "subscriber" &&
      userId
    ) {
      const subscriberEventsSQL = `
        SELECT DISTINCT event_id
        FROM "${schema}"."user_events"
        WHERE user_id = ${sqlText(userId)}
      `;

      const subscriberEventsResult =
        await pgDb.executeSQL(
          subscriberEventsSQL,
          lakeName
        );

      const subscribedEventIds =
        (
          subscriberEventsResult?.data ||
          []
        ).map((row: any) =>
          Number(
            row.event_id
          )
        );

      const effectiveEventIds =
        requestedEventIds.length
          ? subscribedEventIds.filter(
              (id) =>
                requestedEventIds.includes(
                  id
                )
            )
          : subscribedEventIds;

      if (
        effectiveEventIds.length ===
        0
      ) {
        return NextResponse.json(
          {
            data: [],
            pagination: {
              page,
              limit,
              total: 0,
              totalPages: 0,
            },
          }
        );
      }

      // ============================================================
      // FILTERS
      // ============================================================

      const filters: string[] =
        [];

      filters.push(
        `e.id IN (${effectiveEventIds.join(
          ","
        )})`
      );

      if (
        !includePast &&
        !status
      ) {
        filters.push(`
          e.status IN ('Active', 'Upcoming')
        `);
      }

      if (tier) {
        filters.push(`
          (
            LOWER(COALESCE(t.tier_name, s.tier))
            LIKE LOWER('%${escapeSql(tier)}%')
            OR s.id IS NULL
          )
        `);
      }

      if (
        changed !== null
      ) {
        filters.push(`
          (
            s.changed = ${changed}
            OR s.id IS NULL
          )
        `);
      }

      if (status) {
        filters.push(`
          LOWER(e.status)
          = LOWER('${escapeSql(status)}')
        `);
      }

      if (eventName) {
        filters.push(`
          LOWER(e.name)
          LIKE LOWER('%${escapeSql(eventName)}%')
        `);
      }

      if (search) {
        filters.push(`
          LOWER(COALESCE(s.name, ''))
          LIKE LOWER('%${escapeSql(search)}%')
        `);
      }

      if (
        startDate &&
        endDate
      ) {
        filters.push(`
          (
            e.start_date BETWEEN '${escapeSql(startDate)}'
            AND '${escapeSql(endDate)}'

            OR

            e.end_date BETWEEN '${escapeSql(startDate)}'
            AND '${escapeSql(endDate)}'
          )
        `);
      }

      const whereClause =
        filters.length
          ? `WHERE ${filters.join(
              " AND "
            )}`
          : "";

      // ============================================================
      // COUNT QUERY
      // ============================================================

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

      // ============================================================
      // DATA QUERY
      // ============================================================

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

      const [
        sponsorsCountResult,
        sponsorsDataResult,
      ] = await Promise.all([
        pgDb.executeSQL(
          sponsorsCountSQL,
          lakeName
        ),

        pgDb.executeSQL(
          sponsorsDataSQL,
          lakeName
        ),
      ]);

      const totalSponsors =
        Number(
          (
            sponsorsCountResult
              ?.data?.[0] as any
          )?.total || 0
        );

      const sponsors =
        (
          sponsorsDataResult?.data ||
          []
        ) as any[];

      // ============================================================
      // RESPONSE
      // ============================================================

      const responseData =
        sponsors.map(
          (sponsor) => ({
            id: sponsor.id,

            user_id:
              userId,

            name:
              sponsor.name,

            tier:
              sponsor.canonical_tier ||
              sponsor.raw_tier,

            logo_url:
              sponsor.logo_url,

            website_url:
              sponsor.website_url,

            changed:
              sponsor.changed,

            created_at:
              sponsor.created_at,

            updated_at:
              sponsor.updated_at,

            event: {
              id: sponsor.event_id,

              name:
                sponsor.event_name,

              description:
                sponsor.event_description,

              start_date:
                sponsor.start_date,

              end_date:
                sponsor.end_date,

              location:
                sponsor.location,

              status:
                sponsor.status,

              user_id:
                userId,
            },
          })
        );

      return NextResponse.json({
        data: responseData,

        pagination: {
          page,
          limit,
          total: totalSponsors,
          totalPages:
            Math.ceil(
              totalSponsors /
                limit
            ),
        },
      });
    }

    // ============================================================
    // ADMIN/PUBLIC FLOW
    // ============================================================

    const eventFilters: string[] =
      [];

    if (
      requestedEventIds.length
    ) {
      eventFilters.push(`
        e.id IN (${requestedEventIds.join(",")})
      `);
    }

 if (search) {
  const escapedSearch =
    escapeSql(search);

  eventFilters.push(`
    (
      LOWER(e.name)
      LIKE LOWER('%${escapedSearch}%')

      OR

      LOWER(COALESCE(e.location, ''))
      LIKE LOWER('%${escapedSearch}%')
    )
  `);
}

    if (status) {
      eventFilters.push(`
        e.status = '${escapeSql(status)}'
      `);
    } else if (
      !includePast
    ) {
      eventFilters.push(`
        e.status IN ('Active', 'Upcoming')
      `);
    }

    if (
      startDate &&
      endDate
    ) {
      eventFilters.push(`
        (
          e.start_date BETWEEN '${escapeSql(startDate)}'
          AND '${escapeSql(endDate)}'

          OR

          e.end_date BETWEEN '${escapeSql(startDate)}'
          AND '${escapeSql(endDate)}'
        )
      `);
    }

    const whereClause =
      eventFilters.length
        ? `WHERE ${eventFilters.join(
            " AND "
          )}`
        : "";

    // ============================================================
    // EVENTS QUERY ONLY
    // ============================================================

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
        e.created_at

      FROM "${schema}"."${table}" e

      ${whereClause}

      ORDER BY CAST(e.id AS INTEGER) DESC

      LIMIT ${limit}
      OFFSET ${offset}
    `;

    const countSQL = `
      SELECT COUNT(*) AS total
      FROM "${schema}"."${table}" e
      ${whereClause}
    `;

    const [
      eventsResult,
      totalResult,
    ] = await Promise.all([
      pgDb.executeSQL(
        eventsSQL,
        lakeName
      ),

      pgDb.executeSQL(
        countSQL,
        lakeName
      ),
    ]);

    const total = Number(
      (
        totalResult?.data?.[0] as any
      )?.total || 0
    );

    const events =
      (
        eventsResult?.data ||
        []
      ) as any[];

    if (
      events.length === 0
    ) {
      return NextResponse.json({
        data: [],
        pagination: {
          page,
          limit,
          total,
          totalPages:
            Math.ceil(
              total / limit
            ),
        },
        meta: {
          userId,
          effectiveRole,
        },
      });
    }

    // ============================================================
    // EVENT IDS
    // ============================================================

    const eventIds =
      events.map(
        (e) => e.id
      );

    // ============================================================
    // FETCH USER EVENTS
    // ============================================================

    const userEventsSQL = `
      SELECT
        event_id,
        user_id,
        subscribed_at
      FROM "${schema}"."user_events"
      WHERE event_id IN (${eventIds.join(",")})
    `;

    // ============================================================
    // FETCH SPONSORS
    // ============================================================

    const sponsorsSQL = `
      SELECT
        s.id AS sponsor_id,
        s.event_id,
        s.name AS sponsor_name,
        s.logo_url,
        s.tier,
        s.website_url,
        s.changed AS sponsor_changed,
        s.created_at AS sponsor_created_at,
        s.updated_at AS sponsor_updated_at

      FROM "${schema}"."sponsors" s

      WHERE s.event_id IN (${eventIds.join(",")})
    `;

    const [
      userEventsResult,
      sponsorsResult,
    ] = await Promise.all([
      pgDb.executeSQL(
        userEventsSQL,
        lakeName
      ),

      pgDb.executeSQL(
        sponsorsSQL,
        lakeName
      ),
    ]);

    const userEvents =
      (
        userEventsResult?.data ||
        []
      ) as any[];

    const sponsors =
      (
        sponsorsResult?.data ||
        []
      ) as any[];

    // ============================================================
    // GROUP USER EVENTS
    // ============================================================

    const userEventsMap =
      new Map<
        string,
        any
      >();

    userEvents.forEach(
      (row) => {
        userEventsMap.set(
          String(
            row.event_id
          ),
          {
            user_id:
              row.user_id,
            subscribed_at:
              row.subscribed_at,
          }
        );
      }
    );

    // ============================================================
    // GROUP SPONSORS
    // ============================================================

    const sponsorsMap =
      new Map<
        string,
        any[]
      >();

    sponsors.forEach(
      (sponsor) => {
        const eventId =
          String(
            sponsor.event_id
          );

        if (
          !sponsorsMap.has(
            eventId
          )
        ) {
          sponsorsMap.set(
            eventId,
            []
          );
        }

        sponsorsMap
          .get(eventId)!
          .push({
            id: sponsor.sponsor_id,
            name:
              sponsor.sponsor_name,
            logo_url:
              sponsor.logo_url,
            tier:
              sponsor.tier,
            website_url:
              sponsor.website_url,
            changed:
              sponsor.sponsor_changed,
            created_at:
              sponsor.sponsor_created_at,
            updated_at:
              sponsor.sponsor_updated_at,
          });
      }
    );

    // ============================================================
    // FINAL RESPONSE (SAME STRUCTURE)
    // ============================================================

    const paginatedEvents =
      events.map((event) => {
        const eventId =
          String(event.id);

        const userEvent =
          userEventsMap.get(
            eventId
          );

        return {
          id: event.id,

          name: event.name,

          description:
            event.description,

          start_date:
            event.start_date,

          end_date:
            event.end_date,

          location:
            event.location,

          sponsors_portal_link:
            event.sponsors_portal_link,

          isFree:
            event.isFree,

          status:
            event.status,

          created_at:
            event.created_at,

          user_id:
            userEvent
              ?.user_id,

          subscribed_at:
            userEvent?.subscribed_at,

          sponsors:
            sponsorsMap.get(
              eventId
            ) || [],
        };
      });

    return NextResponse.json({
      data: paginatedEvents,

      pagination: {
        page,
        limit,
        total,
        totalPages:
          Math.ceil(
            total / limit
          ),
      },

      meta: {
        userId,
        effectiveRole,
      },
    });
  } catch (error: any) {
    console.error(
      "\n================ GET EVENTS ERROR ================"
    );

    console.error(error);

    return NextResponse.json(
      {
        error:
          error?.status ===
          401
            ? "Authentication required"
            : "Failed to retrieve events",

        details:
          error?.message ||
          "Unknown error",
      },
      {
        status:
          error?.status ||
          500,
      }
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

    const existingEvent = await pgDb.query({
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
      const exists = await pgTableExists(token, "main", "events");
      if (!exists) {
        console.log(" Table doesn't exist, creating...");
        const tableDefinition = TABLES.find((t) => t.table_name === "events");
        if (tableDefinition) {
          await pgCreateTable(token, tableDefinition);
          console.log(" Table created successfully");
        }
      }
      const lakehouse = process.env.KDL_LAKEHOUSE || "mazeevents";
      const lastRow = await pgGetLastInsertedRow(token, lakehouse, "events", "main");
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
      const result = await pgInsert(token, "events", [valueData]);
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
    const existingEvent = await pgDb.query({
      lakeName: process.env.KDL_LAKEHOUSE || "mazeevents",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `id = ${eventId}`,
    });

    if (existingEvent.data.length === 0) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Update the event
    const success = await pgUpdate(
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
    const existingEvent = await pgDb.query({
      lakeName: process.env.KDL_LAKEHOUSE || "mazeevents",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `id = ${eventId}`,
    });

    if (existingEvent.data.length === 0) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Delete the event
    const success = await pgDelete(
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
