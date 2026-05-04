import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { createTable, getLastInsertedRow, insertIntoKDL, updateInKDL, deleteFromKDL, tableExists, TABLES } from "@/lib/kdl";
import { getToken, getCurrentUser, getUserDataFromCookie } from "@/lib/auth";
import { decodeJWT } from "@/util";

const EVENTS_TABLE = TABLES.find((table) => table.table_name === "events");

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

    const roleParam = searchParams.get("role");

    console.log({
      page,
      limit,
      offset,
      roleParam,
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

    let user: any = null;
    let userId: string | number | null = null;
    let effectiveRole: "admin" | "subscriber" | "public" = "public";

    if (token) {
      // Try cookie first
      user = getUserDataFromCookie();

      // Fallback to API
      if (!user) {
        try {
          const kamanUser = await getKamanClient(token)
            .users
            .getCurrentUser() as any;
    console.log("kamanuser=====================>",kamanUser)
          user = {
            id: String(kamanUser.id || kamanUser.sub || ""),
            email: kamanUser.email || "",
            name:
              kamanUser.name ||
              kamanUser.username ||
              kamanUser.firstName ||
              "",
            roles: Array.isArray(kamanUser.roles)
              ? kamanUser.roles
              : [],
          };
        } catch (e) {
          console.error("Failed to fetch user:", e);
        }
      }

      const decoded = decodeJWT(token);

      userId = decoded?.id;

      const roles: string[] =
        user?.roles?.map((r: any) => r.name) || [];

      const isAdmin =
        roles.includes("Admin") ||
        roles.includes("Client Administrator");

      const isSubscriber =
        roles.includes("Subscriber");

      /**
       * ============================================================
       * STEP 4: EFFECTIVE ROLE
       * ============================================================
       */

      if (roleParam) {
        switch (roleParam) {
          case "admin":
          case "Client Administrator":
            if (!isAdmin) {
              return NextResponse.json(
                { error: "Admin access denied" },
                { status: 403 }
              );
            }

            effectiveRole = "admin";
            break;

          case "subscriber":
            if (!isSubscriber) {
              return NextResponse.json(
                { error: "Subscriber access denied" },
                { status: 403 }
              );
            }

            effectiveRole = "subscriber";
            break;

          default:
            return NextResponse.json(
              {
                error: `Invalid role '${roleParam}'`,
              },
              { status: 400 }
            );
        }
      }
    }

    console.log({
      userId,
      effectiveRole,
    });

    /**
     * ============================================================
     * STEP 5: WHERE CLAUSE
     * ============================================================
     */

    let whereClause = "";

    // Apply subscriber filtering ONLY when role param exists
    if (
      roleParam &&
      effectiveRole === "subscriber" &&
      userId
    ) {
      whereClause = `WHERE ue.user_id = ${userId}`;
    }

    /**
     * ============================================================
     * STEP 6: COMMON BASE QUERY
     * ============================================================
     */

    const baseQuery = `
      FROM "${schema}"."${table}" e
      LEFT JOIN "${schema}"."user_events" ue
        ON e.id = ue.event_id
      ${whereClause}
    `;

    /**
     * ============================================================
     * STEP 7: DATA QUERY
     * ============================================================
     */

    const dataSQL = `
      SELECT
        e.*,
        ue.user_id,
        ue.subscribed_at
      ${baseQuery}
      LIMIT ${limit}
      OFFSET ${offset}
    `;

    /**
     * ============================================================
     * STEP 8: COUNT QUERY
     * ============================================================
     */

    const countSQL = `
      SELECT COUNT(*) AS total
      ${baseQuery}
    `;

    /**
     * ============================================================
     * STEP 9: EXECUTE QUERIES
     * ============================================================
     */

    const kaman = getKamanClient(token || undefined);

    const [result, totalResult] = await Promise.all([
      kaman.kdl.executeSQL(dataSQL, lakeName),
      kaman.kdl.executeSQL(countSQL, lakeName),
    ]);

    const total = Number(
      totalResult?.data?.[0]?.total || 0
    );

    /**
     * ============================================================
     * STEP 10: RESPONSE
     * ============================================================
     */

    return NextResponse.json({
      data: result?.data || [],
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
    console.error(
      "\n================ GET EVENTS ERROR ================"
    );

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
    console.log(token,"===================token");
    
    const kaman = getKamanClient(token);
console.log("=================>kaman==========", kaman);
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

      return NextResponse.json(valueData, { status: 201 });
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
    if (!body.id || !body.name || !body.start_date || !body.end_date || !body.status) {
      return NextResponse.json({ error: "Missing required fields (id, name, start_date, end_date, status)" }, { status: 400 });
    }

    const token = await getToken();
    const kaman = getKamanClient(token);

    // Check if the event exists
    const existingEvent = await kaman.kdl.query({
      lakeName: process.env.KDL_LAKEHOUSE || "mazeevents",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `id = '${body.id}'`,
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
        isFree:body.isFree,
      },
      `id = '${body.id}'`
    );

    if (!success) {
      return NextResponse.json({ error: "Failed to update event" }, { status: 500 });
    }

    return NextResponse.json({ message: "Event updated successfully" });
  } catch (error) {
    console.error("Error updating event:", error);
    return NextResponse.json({ error: "Failed to update event" }, { status: 500 });
  }
}

// DELETE: Delete an event
export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    // Validate the ID parameter
    if (!id) {
      return NextResponse.json({ error: "Event ID is required" }, { status: 400 });
    }

    const token = await getToken();
    const kaman = getKamanClient(token);

    // Check if the event exists
    const existingEvent = await kaman.kdl.query({
      lakeName: process.env.KDL_LAKEHOUSE || "mazeevents",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `id = '${id}'`,
    });

    if (existingEvent.data.length === 0) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Delete the event
    const success = await deleteFromKDL(
      token as string,
      "events",
      `id = '${id}'`
    );

    if (!success) {
      return NextResponse.json({ error: "Failed to delete event" }, { status: 500 });
    }

    return NextResponse.json({ message: "Event deleted successfully" });
  } catch (error) {
    console.error("Error deleting event:", error);
    return NextResponse.json({ error: "Failed to delete event" }, { status: 500 });
  }
}