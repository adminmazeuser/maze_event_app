import { NextRequest, NextResponse } from "next/server";
import { pgCreateTable, pgDelete, pgExecuteSQL, pgGetLastInsertedRow, pgInsert, pgTableExists } from "@/lib/db";
import { TABLES } from "@/lib/kdl";
import { getToken } from "@/lib/auth";

const SCHEMA = "main";
const TABLE = "tiers";
const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";
const TIER_TABLE_DEF = TABLES.find((t) => t.table_name === TABLE);

async function ensureTable(token: string) {
  const exists = await pgTableExists(token, SCHEMA, TABLE);
  if (!exists && TIER_TABLE_DEF) {
    await pgCreateTable(token, TIER_TABLE_DEF);
  }
}

// GET /api/tiers — list all tiers ordered by monetary_value desc
export async function GET() {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    await ensureTable(token);

    const sql = `SELECT id, tier_name, monetary_value, created_at, updated_at
                 FROM "${SCHEMA}"."${TABLE}"
                 ORDER BY monetary_value DESC`;
    const result = await pgExecuteSQL(token, sql);

    return NextResponse.json({ data: result.data || [] });
  } catch (error) {
    console.error("[Tiers GET] Error:", error);
    return NextResponse.json({ error: "Failed to fetch tiers" }, { status: 500 });
  }
}

// POST /api/tiers — create a new tier
export async function POST(request: NextRequest) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const body = await request.json();
    const { tier_name, monetary_value } = body;

    if (!tier_name || typeof tier_name !== "string" || !tier_name.trim()) {
      return NextResponse.json({ error: "tier_name is required" }, { status: 400 });
    }
    if (monetary_value === undefined || monetary_value === null || isNaN(Number(monetary_value))) {
      return NextResponse.json({ error: "monetary_value must be a number" }, { status: 400 });
    }

    await ensureTable(token);

    // Check uniqueness
    const dupCheck = await pgExecuteSQL<{ id: number }>(
      token,
      `SELECT id FROM "${SCHEMA}"."${TABLE}" WHERE LOWER(tier_name) = LOWER('${tier_name.trim().replace(/'/g, "''")}') LIMIT 1`,
    );
    if (dupCheck.data.length > 0) {
      return NextResponse.json({ error: "A tier with that name already exists" }, { status: 400 });
    }

    const lastRow = await pgGetLastInsertedRow(token, KDL_LAKEHOUSE, TABLE, SCHEMA);
    const lastId = Number((lastRow as Record<string, unknown>)?.id || 0);
    const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;
    const now = new Date().toISOString();

    const newTier = {
      id: nextId,
      tier_name: tier_name.trim(),
      monetary_value: Number(monetary_value),
      created_at: now,
      updated_at: now,
    };

    await pgInsert(token, TABLE, [newTier], SCHEMA);

    return NextResponse.json({ data: newTier }, { status: 201 });
  } catch (error) {
    console.error("[Tiers POST] Error:", error);
    return NextResponse.json({ error: "Failed to create tier" }, { status: 500 });
  }
}
