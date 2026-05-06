import { NextRequest, NextResponse } from "next/server";
import { deleteFromKDL, executeSQL, updateInKDL } from "@/lib/kdl";
import { getToken } from "@/lib/auth";

const SCHEMA = "main";
const TABLE = "tiers";

// PUT /api/tiers/:id — update tier_name and/or monetary_value
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const { id } = await params;
    const numId = Number(id);
    if (isNaN(numId)) {
      return NextResponse.json({ error: "Invalid tier id" }, { status: 400 });
    }

    const body = await request.json();
    const { tier_name, monetary_value } = body;

    if (!tier_name && monetary_value === undefined) {
      return NextResponse.json({ error: "Provide tier_name or monetary_value to update" }, { status: 400 });
    }

    // Verify tier exists
    const existing = await executeSQL<{ id: number }>(
      token,
      `SELECT id FROM "${SCHEMA}"."${TABLE}" WHERE id = ${numId} LIMIT 1`,
    );
    if (existing.data.length === 0) {
      return NextResponse.json({ error: "Tier not found" }, { status: 404 });
    }

    const updates: Record<string, string | number> = {
      updated_at: new Date().toISOString(),
    };
    if (tier_name && typeof tier_name === "string" && tier_name.trim()) {
      updates.tier_name = tier_name.trim();
    }
    if (monetary_value !== undefined && !isNaN(Number(monetary_value))) {
      updates.monetary_value = Number(monetary_value);
    }

    await updateInKDL(token, TABLE, updates, `id = ${numId}`, SCHEMA);

    const updated = await executeSQL(
      token,
      `SELECT id, tier_name, monetary_value, created_at, updated_at FROM "${SCHEMA}"."${TABLE}" WHERE id = ${numId} LIMIT 1`,
    );

    return NextResponse.json({ data: updated.data[0] ?? null });
  } catch (error) {
    console.error("[Tiers PUT] Error:", error);
    return NextResponse.json({ error: "Failed to update tier" }, { status: 500 });
  }
}

// DELETE /api/tiers/:id — delete a tier (and its mapping_tier_name mappings)
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const { id } = await params;
    const numId = Number(id);
    if (isNaN(numId)) {
      return NextResponse.json({ error: "Invalid tier id" }, { status: 400 });
    }

    // Verify tier exists
    const existing = await executeSQL<{ id: number }>(
      token,
      `SELECT id FROM "${SCHEMA}"."${TABLE}" WHERE id = ${numId} LIMIT 1`,
    );
    if (existing.data.length === 0) {
      return NextResponse.json({ error: "Tier not found" }, { status: 404 });
    }

    // Delete dependent mapping_tier_name mappings first
    await deleteFromKDL(token, "mapping_tier_name", `tier_id = ${numId}`, SCHEMA);

    // Delete the tier
    await deleteFromKDL(token, TABLE, `id = ${numId}`, SCHEMA);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Tiers DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to delete tier" }, { status: 500 });
  }
}
