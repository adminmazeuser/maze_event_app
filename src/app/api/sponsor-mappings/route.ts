import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import {
  createTable,
  getLastInsertedRow,
  insertIntoKDL,
  tableExists,
  updateInKDL,
  TABLES,
} from "@/lib/kdl";
import { getToken } from "@/lib/auth";

const MAPPINGS_TABLE = TABLES.find((t) => t.table_name === "sponsor_mappings");
const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

interface SponsorRow {
  id: number;
  name: string;
  event_id: number;
}

// GET: List all sponsor mappings (with sponsor details joined in)
export async function GET() {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const kaman = getKamanClient(token);
    const schema = MAPPINGS_TABLE?.schema_name || "main";
    const table = MAPPINGS_TABLE?.table_name || "sponsor_mappings";

    // Ensure table exists
    const exists = await tableExists(token, schema, table);
    if (!exists) {
      const tableDef = TABLES.find((t) => t.table_name === table);
      if (tableDef) {
        await createTable(token, tableDef);
      }
    }

    // JOIN with sponsors table to get current names + event info
    const sql = `
      SELECT
        m.id,
        m.received_sponsor_id,
        m.mapped_sponsor_id,
        m.received_name,
        m.mapped_name,
        m.created_at,
        m.updated_at,
        rs.name AS received_sponsor_current_name,
        rs.event_id AS received_event_id,
        ms.name AS mapped_sponsor_current_name,
        ms.event_id AS mapped_event_id
      FROM "${schema}"."${table}" m
      LEFT JOIN "${schema}"."sponsors" rs ON rs.id = m.received_sponsor_id
      LEFT JOIN "${schema}"."sponsors" ms ON ms.id = m.mapped_sponsor_id
      ORDER BY m.id DESC
    `;

    const result = await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);

    return NextResponse.json({ data: result.data || [] });
  } catch (error) {
    console.error("[Sponsor Mappings GET] Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch sponsor mappings" },
      { status: 500 },
    );
  }
}

// POST: Create a new sponsor mapping (using IDs)
export async function POST(request: NextRequest) {
  try {
    const token = await getToken();

    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const body = await request.json();
    const { received_sponsor_id, mapped_sponsor_id } = body;

    if (!received_sponsor_id || !mapped_sponsor_id) {
      return NextResponse.json(
        {
          error:
            "received_sponsor_id and mapped_sponsor_id are required",
        },
        { status: 400 },
      );
    }

    if (Number(received_sponsor_id) === Number(mapped_sponsor_id)) {
      return NextResponse.json(
        {
          error:
            "received_sponsor_id and mapped_sponsor_id must be different",
        },
        { status: 400 },
      );
    }

    const schema = MAPPINGS_TABLE?.schema_name || "main";
    const table = MAPPINGS_TABLE?.table_name || "sponsor_mappings";

    // Ensure mapping table exists
    const exists = await tableExists(token, schema, table);

    if (!exists) {
      const tableDef = TABLES.find((t) => t.table_name === table);

      if (tableDef) {
        await createTable(token, tableDef);
      }
    }

    const kaman = getKamanClient(token);

    // Verify sponsors exist
    const sponsorsCheck = await kaman.kdl.executeSQL(
      `SELECT id, name, event_id
       FROM "${schema}"."sponsors"
       WHERE id IN (${received_sponsor_id}, ${mapped_sponsor_id})`,
      KDL_LAKEHOUSE,
    );

    const foundSponsors =
      (sponsorsCheck.data || []) as unknown as SponsorRow[];

    const receivedSponsor = foundSponsors.find(
      (s) => Number(s.id) === Number(received_sponsor_id),
    );

    const mappedSponsor = foundSponsors.find(
      (s) => Number(s.id) === Number(mapped_sponsor_id),
    );

    if (!receivedSponsor) {
      return NextResponse.json(
        {
          error: `Received sponsor with id ${received_sponsor_id} not found`,
        },
        { status: 404 },
      );
    }

    if (!mappedSponsor) {
      return NextResponse.json(
        {
          error: `Mapped sponsor with id ${mapped_sponsor_id} not found`,
        },
        { status: 404 },
      );
    }

    // Prevent duplicate mapping
    const exactDup = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: schema,
      tableName: table,
      where: `received_sponsor_id = ${received_sponsor_id}
              AND mapped_sponsor_id = ${mapped_sponsor_id}`,
    });

    if (exactDup.data && exactDup.data.length > 0) {
      return NextResponse.json(
        {
          error:
            "This exact mapping (received → mapped) already exists",
        },
        { status: 400 },
      );
    }

    // Get next mapping ID
    const lastRow = await getLastInsertedRow(
      token,
      KDL_LAKEHOUSE,
      table,
      schema,
    );

    const lastIdRaw = (lastRow as Record<string, unknown>)?.id;

    const lastId =
      typeof lastIdRaw === "number"
        ? lastIdRaw
        : Number(lastIdRaw || 0);

    const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;

    const now = new Date().toISOString();

    const newMapping = {
      id: nextId,
      received_sponsor_id: Number(received_sponsor_id),
      mapped_sponsor_id: Number(mapped_sponsor_id),
      received_name: receivedSponsor.name,
      mapped_name: mappedSponsor.name,
      created_at: now,
      updated_at: now,
    };

    // Insert mapping
    await insertIntoKDL(token, table, [newMapping]);

    // Update sponsors table
    // mapped_sponsor_name = received sponsor name
    await updateInKDL(
      token,
      "sponsors",
      {
        mapped_sponsor_name: receivedSponsor.name,
        updated_at: now,
      },
      `id = ${mapped_sponsor_id}`,
    );

    return NextResponse.json(newMapping, { status: 201 });
  } catch (error) {
    console.error("[Sponsor Mappings POST] Error:", error);

    return NextResponse.json(
      { error: "Failed to create sponsor mapping" },
      { status: 500 },
    );
  }
}