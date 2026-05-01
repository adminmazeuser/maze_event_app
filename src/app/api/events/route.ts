import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { createTable, getLastInsertedRow, insertIntoKDL, updateInKDL, deleteFromKDL, tableExists, TABLES } from "@/lib/kdl";
import { getCurrentUser, getToken, getUserFromCookie } from "@/lib/auth";
import { decodeJWT } from "@/util";

const EVENTS_TABLE = TABLES.find((table) => table.table_name === "events");

// GET: Retrieve all events
export async function GET(request: NextRequest) {
  try {
    console.log("\n================ GET EVENTS API ================");

    /**
     * ============================================================
     * STEP 1: PAGINATION
     * ============================================================
     */

    const { searchParams } = new URL(request.url);

    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "10", 10);

    const offset = (page - 1) * limit;

    console.log("Pagination:", {
      page,
      limit,
      offset,
    });

    /**
     * ============================================================
     * STEP 2: AUTHENTICATION
     * ============================================================
     */

    console.log("\n[AUTH] Getting token");

    const token = await getToken();

    console.log("Token Exists:", !!token);

    if (!token) {
      console.error("[AUTH ERROR] Missing authentication token");

      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      );
    }

    console.log("\n[AUTH] Decoding JWT");

    const user = await getCurrentUser();
    const decodeValue = await decodeJWT(token);
    console.log("decodeValue",decodeValue);
    
    const userToken = await getToken();
    console.log("getUserFromCookie userToken:",userToken);

    console.log("getUserFromCookie User:");
    console.log(JSON.stringify(user, null, 2));

    /**
     * ============================================================
     * STEP 3: ROLE CHECK
     * ============================================================
     */

    const roleNames =
      user?.roles?.map((role: any) => role.name) || [];

    console.log("User Roles:", roleNames);

    const isAdmin =
      roleNames.includes("Admin") ||
      roleNames.includes("Client Administrator");

    const isSubscriber =
      roleNames.includes("Subscriber");

    console.log("isAdmin:", isAdmin);
    console.log("isSubscriber:", isSubscriber);

    if (!isAdmin && !isSubscriber) {
      console.error("[AUTH ERROR] Unauthorized role");

      return NextResponse.json(
        { error: "Unauthorized role" },
        { status: 403 }
      );
    }

    /**
     * ============================================================
     * STEP 4: TABLE CONFIG
     * ============================================================
     */

    const lakeName =
      process.env.KDL_LAKEHOUSE || "mazeevents";

    const schema =
      EVENTS_TABLE?.schema_name || "main";

    const table =
      EVENTS_TABLE?.table_name || "events";

    console.log("Lake:", lakeName);
    console.log("Schema:", schema);
    console.log("Table:", table);

    /**
     * ============================================================
     * STEP 5: BUILD SQL
     * ============================================================
     */

    let dataSQL = "";
    let countSQL = "";

    if (isAdmin) {
      console.log("\n[ACCESS] Admin Access");

      dataSQL = `
        SELECT *
        FROM "${schema}"."${table}"
        LIMIT ${limit}
        OFFSET ${offset}
      `;

      countSQL = `
        SELECT COUNT(*) AS total
        FROM "${schema}"."${table}"
      `;
    } else {
      console.log("\n[ACCESS] Subscriber Access");

      dataSQL = `
        SELECT e.*
        FROM "${schema}"."${table}" e
        INNER JOIN "${schema}"."user_events" ue
          ON e.id = ue.event_id
        WHERE ue.user_id = ${user.id}
        LIMIT ${limit}
        OFFSET ${offset}
      `;

      countSQL = `
        SELECT COUNT(*) AS total
        FROM "${schema}"."${table}" e
        INNER JOIN "${schema}"."user_events" ue
          ON e.id = ue.event_id
        WHERE ue.user_id = ${user.id}
      `;
    }

    console.log("\nGenerated Data SQL:");
    console.log(dataSQL);

    console.log("\nGenerated Count SQL:");
    console.log(countSQL);

    /**
     * ============================================================
     * STEP 6: EXECUTE QUERIES
     * ============================================================
     */

    console.log("\n[DB] Initializing Kaman Client");

    const kaman = getKamanClient(token);

    console.log("[DB] Executing Queries");

    const [result, totalResult] = await Promise.all([
      kaman.kdl.executeSQL(dataSQL, lakeName),
      kaman.kdl.executeSQL(countSQL, lakeName),
    ]);

    console.log("\nData Result:");
    console.log(JSON.stringify(result, null, 2));

    console.log("\nCount Result:");
    console.log(JSON.stringify(totalResult, null, 2));

    /**
     * ============================================================
     * STEP 7: RESPONSE
     * ============================================================
     */

    const total =
      Number((totalResult?.data?.[0] as any)?.total || 0);

    const responsePayload = {
      data: result?.data || [],
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };

    console.log("\n================ SUCCESS RESPONSE ================");
    console.log(JSON.stringify(responsePayload, null, 2));

    return NextResponse.json(responsePayload);

  } catch (error: any) {
    console.error(
      "\n================ GET EVENTS ERROR ================"
    );

    console.error("Error:");
    console.error(error);

    console.error("Message:");
    console.error(error?.message);

    console.error("Status:");
    console.error(error?.status);

    console.error("Stack:");
    console.error(error?.stack);

    if (error?.status === 401) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      );
    }

    return NextResponse.json(
      {
        error: "Failed to retrieve events",
        details: error?.message || "Unknown error",
      },
      { status: 500 }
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
        created_at: new Date().toISOString()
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