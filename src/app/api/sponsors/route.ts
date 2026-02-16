import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { createTable, getLastInsertedRow, insertIntoKDL, updateInKDL, deleteFromKDL, tableExists, TABLES } from "@/lib/kdl";
import { getToken } from "@/lib/auth";

const SPONSORS_TABLE = TABLES.find((t) => t.table_name === "sponsors");
const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "maze_events";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "100", 10);
    const offset = (page - 1) * limit;
    const eventId = searchParams.get("event_id");
    const tier = searchParams.get("tier");
    const changed = searchParams.get("changed");

    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const kaman = getKamanClient(token);

    const whereClauses: string[] = [];
    if (eventId) whereClauses.push(`event_id = ${eventId}`);
    if (tier) whereClauses.push(`tier = '${tier.replace(/'/g, "''")}'`);
    if (changed === "true") whereClauses.push(`changed = true`);
    if (changed === "false") whereClauses.push(`changed = false`);

    const where = whereClauses.length > 0 ? whereClauses.join(" AND ") : undefined;

    let data: any[] = [];
    let total = 0;
    try {
      const result = await kaman.kdl.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: SPONSORS_TABLE?.schema_name || "main",
        tableName: SPONSORS_TABLE?.table_name || "sponsors",
        where,
        limit,
        offset,
        orderBy: "event_id ASC, name ASC",
      });
      data = result.data || [];

      const totalResult = await kaman.kdl.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: SPONSORS_TABLE?.schema_name || "main",
        tableName: SPONSORS_TABLE?.table_name || "sponsors",
        columns: ["COUNT(*) AS total"],
        where,
      });
      total = Number((totalResult.data?.[0] as any)?.total || 0);
    } catch (queryError: any) {
      // Table may not exist yet — return empty
      console.log("Sponsors query failed (table may not exist):", queryError?.message);
    }

    return NextResponse.json({
      data,
      pagination: { page, limit, total },
    });
  } catch (error: any) {
    console.error("Error retrieving sponsors:", error);
    if (error.status === 401) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    return NextResponse.json({ error: "Failed to retrieve sponsors" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body.event_id || !body.name) {
      return NextResponse.json({ error: "event_id and name are required" }, { status: 400 });
    }

    const token: any = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const exists = await tableExists(token, "main", "sponsors");
    if (!exists) {
      const tableDef = TABLES.find((t) => t.table_name === "sponsors");
      if (tableDef) await createTable(token, tableDef);
    }

    const lastRow = await getLastInsertedRow(token, KDL_LAKEHOUSE, "sponsors", "main");
    const lastIdRaw = lastRow?.id;
    const lastId = typeof lastIdRaw === "number" ? lastIdRaw : Number(lastIdRaw || 0);
    const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;

    const now = new Date().toISOString();
    const sponsorData = {
      id: nextId,
      event_id: body.event_id,
      name: body.name,
      logo_url: body.logo_url || null,
      tier: body.tier || null,
      website_url: body.website_url || null,
      changed: body.changed ?? false,
      created_at: now,
      updated_at: now,
    };

    await insertIntoKDL(token, "sponsors", [sponsorData]);
    return NextResponse.json(sponsorData, { status: 201 });
  } catch (error) {
    console.error("Error creating sponsor:", error);
    return NextResponse.json({ error: "Failed to create sponsor" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body.id) {
      return NextResponse.json({ error: "Sponsor ID is required" }, { status: 400 });
    }

    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const kaman = getKamanClient(token);

    const existing = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `id = ${body.id}`,
    });

    if (existing.data.length === 0) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    const success = await updateInKDL(
      token as string,
      "sponsors",
      {
        name: body.name,
        logo_url: body.logo_url,
        tier: body.tier,
        website_url: body.website_url,
        changed: body.changed ?? false,
        updated_at: new Date().toISOString(),
      },
      `id = ${body.id}`
    );

    if (!success) {
      return NextResponse.json({ error: "Failed to update sponsor" }, { status: 500 });
    }

    return NextResponse.json({ message: "Sponsor updated successfully" });
  } catch (error) {
    console.error("Error updating sponsor:", error);
    return NextResponse.json({ error: "Failed to update sponsor" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "Sponsor ID is required" }, { status: 400 });
    }

    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const kaman = getKamanClient(token);

    const existing = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `id = ${id}`,
    });

    if (existing.data.length === 0) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    const success = await deleteFromKDL(
      token as string,
      "sponsors",
      `id = ${id}`
    );

    if (!success) {
      return NextResponse.json({ error: "Failed to delete sponsor" }, { status: 500 });
    }

    return NextResponse.json({ message: "Sponsor deleted successfully" });
  } catch (error) {
    console.error("Error deleting sponsor:", error);
    return NextResponse.json({ error: "Failed to delete sponsor" }, { status: 500 });
  }
}
