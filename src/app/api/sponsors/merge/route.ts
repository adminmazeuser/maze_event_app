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

/**
 * POST /api/sponsors/merge
 *
 * Body: { source_id, target_id }
 *   - source_id  → the duplicate sponsor that will become an alias
 *   - target_id  → the canonical sponsor that source merges into
 *
 * Pipeline (light merge — keeps existing alias-mapping data model):
 *   1. Validate input + both sponsors exist + ids differ
 *   2. Reject if a mapping (source → target) already exists
 *   3. Insert row into sponsor_mappings
 *   4. Update target sponsor's mapped_sponsor_name to source's name
 */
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
    const sourceId = body?.source_id ?? body?.received_sponsor_id;
    const targetId = body?.target_id ?? body?.mapped_sponsor_id;

    if (!sourceId || !targetId) {
      return NextResponse.json(
        { error: "source_id and target_id are required" },
        { status: 400 },
      );
    }

    if (Number(sourceId) === Number(targetId)) {
      return NextResponse.json(
        { error: "source_id and target_id must be different" },
        { status: 409 },
      );
    }

    const schema = MAPPINGS_TABLE?.schema_name || "main";
    const table = MAPPINGS_TABLE?.table_name || "sponsor_mappings";

    const exists = await tableExists(token, schema, table);
    if (!exists) {
      const tableDef = TABLES.find((t) => t.table_name === table);
      if (tableDef) await createTable(token, tableDef);
    }

    const kaman = getKamanClient(token);

    const sponsorsCheck = await kaman.kdl.executeSQL(
      `SELECT id, name, event_id
       FROM "${schema}"."sponsors"
       WHERE id IN (${Number(sourceId)}, ${Number(targetId)})`,
      KDL_LAKEHOUSE,
    );

    const foundSponsors =
      (sponsorsCheck.data || []) as unknown as SponsorRow[];

    const sourceSponsor = foundSponsors.find(
      (s) => Number(s.id) === Number(sourceId),
    );
    const targetSponsor = foundSponsors.find(
      (s) => Number(s.id) === Number(targetId),
    );

    if (!sourceSponsor) {
      return NextResponse.json(
        { error: `Source sponsor with id ${sourceId} not found` },
        { status: 404 },
      );
    }
    if (!targetSponsor) {
      return NextResponse.json(
        { error: `Target sponsor with id ${targetId} not found` },
        { status: 404 },
      );
    }

    const exactDup = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: schema,
      tableName: table,
      where: `received_sponsor_id = ${Number(sourceId)}
              AND mapped_sponsor_id = ${Number(targetId)}`,
    });

    if (exactDup.data && exactDup.data.length > 0) {
      return NextResponse.json(
        { error: "These sponsors are already merged" },
        { status: 409 },
      );
    }

    const lastRow = await getLastInsertedRow(
      token,
      KDL_LAKEHOUSE,
      table,
      schema,
    );
    const lastIdRaw = (lastRow as Record<string, unknown>)?.id;
    const lastId =
      typeof lastIdRaw === "number" ? lastIdRaw : Number(lastIdRaw || 0);
    const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;

    const now = new Date().toISOString();

    const newMapping = {
      id: nextId,
      received_sponsor_id: Number(sourceId),
      mapped_sponsor_id: Number(targetId),
      received_name: sourceSponsor.name,
      mapped_name: targetSponsor.name,
      created_at: now,
      updated_at: now,
    };

    await insertIntoKDL(token, table, [newMapping]);

    await updateInKDL(
      token,
      "sponsors",
      {
        mapped_sponsor_name: sourceSponsor.name,
        updated_at: now,
      },
      `id = ${Number(targetId)}`,
    );

    return NextResponse.json(
      {
        success: true,
        mapping: newMapping,
        message: `Merged "${sourceSponsor.name}" into "${targetSponsor.name}"`,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("[Sponsors Merge POST] Error:", error);
    return NextResponse.json(
      { error: "Failed to merge sponsors" },
      { status: 500 },
    );
  }
}
