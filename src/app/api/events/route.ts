import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { createTable, getLastInsertedRow, insertIntoKDL, tableExists, TABLES } from "@/lib/kdl";
import { getToken } from "@/lib/auth";

const EVENTS_TABLE = TABLES.find((table) => table.table_name === "events");

// GET: Retrieve all events
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "10", 10);
    const offset = (page - 1) * limit;

    const token = await getToken();

    if (!token) {
      console.error("Error: Missing authentication token");
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const kaman = getKamanClient(token);

    const result = await kaman.kdl.query({
      lakeName: process.env.KDL_LAKEHOUSE || "maze_events",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      limit,
      offset,
    });

    const totalResult = await kaman.kdl.query({
      lakeName: process.env.KDL_LAKEHOUSE || "maze_events",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      columns: ["COUNT(*) AS total"],
    });

    const total = totalResult.data?.[0]?.total || 0;

    return NextResponse.json({
      data: result.data || [],
      pagination: {
        page,
        limit,
        total,
      },
    });
  } catch (error) {
    console.error("Error retrieving events with pagination:", error);

    if (error.status === 401) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    return NextResponse.json({ error: "Failed to retrieve events" }, { status: 500 });
  }
}

// POST: Create a new event
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json());

    if (!body.id || !body.name || !body.start_date || !body.end_date || !body.status || !body.description || !body.location) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const token:any = await getToken();
    const kaman = getKamanClient(token);

    const existingEvent = await kaman.kdl.query({
      lakeName: process.env.KDL_LAKEHOUSE || "maze_events",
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
      const lakehouse = process.env.KDL_LAKEHOUSE || "maze_events";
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
    if (!body.id || !body.name || !body.start_date || !body.end_date || !body.status || !body.description || !body.location) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const token = await getToken();
    const kaman = getKamanClient(token);

    // Check if the event exists
    const existingEvent = await kaman.kdl.query({
      lakeName: process.env.KDL_LAKEHOUSE || "maze_events",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `id = '${body.id}'`,
    });

    if (existingEvent.data.length === 0) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Update the event
    const updateResult = await kaman.kdl.update({
      lakeName: process.env.KDL_LAKEHOUSE || "maze_events",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      data: {
        name: body.name,
        description: body.description,
        start_date: body.start_date,
        end_date: body.end_date,
        location: body.location,
        sponsors_portal_link: body.sponsors_portal_link,
        status: body.status,
        updated_at: new Date().toISOString(),
      },
      where: `id = '${body.id}'`,
    });

    if (updateResult.rowCount === 0) {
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
      lakeName: process.env.KDL_LAKEHOUSE || "maze_events",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `id = '${id}'`,
    });

    if (existingEvent.data.length === 0) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Delete the event
    const deleteResult = await kaman.kdl.delete({
      lakeName: process.env.KDL_LAKEHOUSE || "maze_events",
      schemaName: EVENTS_TABLE?.schema_name || "main",
      tableName: EVENTS_TABLE?.table_name || "events",
      where: `id = '${id}'`,
    });

    if (deleteResult.rowCount === 0) {
      return NextResponse.json({ error: "Failed to delete event" }, { status: 500 });
    }

    return NextResponse.json({ message: "Event deleted successfully" });
  } catch (error) {
    console.error("Error deleting event:", error);
    return NextResponse.json({ error: "Failed to delete event" }, { status: 500 });
  }
}