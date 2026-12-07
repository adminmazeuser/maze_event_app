import { NextRequest, NextResponse } from "next/server";
import { pgCreateTable, pgDelete, pgExecuteSQL, pgGetLastInsertedRow, pgInsert, pgTableExists } from "@/lib/db";
import { TABLES } from "@/lib/kdl";
import { getToken } from "@/lib/auth";

const SCHEMA = "main";
const TABLE = "mapping_tier_name";
const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";
const TABLE_DEF = TABLES.find((t) => t.table_name === TABLE);

async function ensureTable(token: string) {
  const exists = await pgTableExists(token, SCHEMA, TABLE);
  if (!exists && TABLE_DEF) {
    await pgCreateTable(token, TABLE_DEF);
  }
}

// GET /api/tier-mapping — list all mapping_tier_name mappings joined with tiers
export async function GET() {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    await ensureTable(token);

    const sql = `
      SELECT
        f.id,
        f.found_name,
        f.tier_id,
        f.created_at,
        t.tier_name,
        t.monetary_value
      FROM "${SCHEMA}"."${TABLE}" f
      LEFT JOIN "${SCHEMA}"."tiers" t ON t.id = f.tier_id
      ORDER BY f.id DESC
    `;
    const result = await pgExecuteSQL(token, sql);

    return NextResponse.json({ data: result.data || [] });
  } catch (error) {
    console.error("[TierMapping GET] Error:", error);
    return NextResponse.json({ error: "Failed to fetch tier mappings" }, { status: 500 });
  }
}

// POST /api/tier-mapping — create a new found_name → tier mapping
export async function POST(request: NextRequest) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const body = await request.json();
    const { found_name, tier_id } = body;

    if (!found_name || typeof found_name !== "string" || !found_name.trim()) {
      return NextResponse.json({ error: "found_name is required" }, { status: 400 });
    }
    if (!tier_id || isNaN(Number(tier_id))) {
      return NextResponse.json({ error: "tier_id must be a valid tier id" }, { status: 400 });
    }

    const numTierId = Number(tier_id);

    // Verify the target tier exists
    const tierCheck = await pgExecuteSQL<{ id: number }>(
      token,
      `SELECT id FROM "${SCHEMA}"."tiers" WHERE id = ${numTierId} LIMIT 1`,
    );
    if (tierCheck.data.length === 0) {
      return NextResponse.json({ error: `Tier with id ${numTierId} not found` }, { status: 404 });
    }

    await ensureTable(token);

    // Prevent duplicate found_name mapping
    const dupCheck = await pgExecuteSQL<{ id: number }>(
      token,
      `SELECT id FROM "${SCHEMA}"."${TABLE}" WHERE LOWER(found_name) = LOWER('${found_name.trim().replace(/'/g, "''")}') LIMIT 1`,
    );
    if (dupCheck.data.length > 0) {
      return NextResponse.json({ error: "A mapping for that found_name already exists" }, { status: 400 });
    }

    const lastRow = await pgGetLastInsertedRow(token, KDL_LAKEHOUSE, TABLE, SCHEMA);
    const lastId = Number((lastRow as Record<string, unknown>)?.id || 0);
    const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;
    const now = new Date().toISOString();

    const newMapping = {
      id: nextId,
      found_name: found_name.trim(),
      tier_id: numTierId,
      created_at: now,
    };

    await pgInsert(token, TABLE, [newMapping], SCHEMA);

    // Fetch with joined tier info to return
    const inserted = await pgExecuteSQL(
      token,
      `SELECT f.id, f.found_name, f.tier_id, f.created_at, t.tier_name, t.monetary_value
       FROM "${SCHEMA}"."${TABLE}" f
       LEFT JOIN "${SCHEMA}"."tiers" t ON t.id = f.tier_id
       WHERE f.id = ${nextId} LIMIT 1`,
    );

    return NextResponse.json({ data: inserted.data[0] ?? newMapping }, { status: 201 });
  } catch (error) {
    console.error("[TierMapping POST] Error:", error);
    return NextResponse.json({ error: "Failed to create tier mapping" }, { status: 500 });
  }
}

// DELETE /api/tier-mapping?found_name=X — remove a mapping by found_name
export async function DELETE(request: NextRequest) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const found_name = searchParams.get("found_name");
    if (!found_name) {
      return NextResponse.json({ error: "found_name query param is required" }, { status: 400 });
    }

    await pgDelete(
      token,
      TABLE,
      `LOWER(found_name) = LOWER('${found_name.trim().replace(/'/g, "''")}')`,
      SCHEMA,
    );

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[TierMapping DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to delete tier mapping" }, { status: 500 });
  }
}
