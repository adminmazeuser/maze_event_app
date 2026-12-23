import { NextRequest, NextResponse } from "next/server";
import { deleteRows, queryOne, sql, updateRows } from "@/lib/kdlDb";
import { getToken } from "@/lib/auth";
import { parseRank } from "@/lib/series";

const TIER_COLUMNS = sql`id, tier_name, monetary_value, rank, created_at, updated_at`;

// PUT /api/tiers/:id — update tier_name, monetary_value and/or rank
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

    if (!tier_name && monetary_value === undefined && body?.rank === undefined) {
      return NextResponse.json({ error: "Provide tier_name, monetary_value or rank to update" }, { status: 400 });
    }

    const data: { updated_at: Date; tier_name?: string; monetary_value?: number; rank?: number | null } = {
      updated_at: new Date(),
    };
    if (body?.rank !== undefined) {
      const rank = parseRank(body.rank);
      if (rank === false) {
        return NextResponse.json({ error: "rank must be a whole number from 1 to 100" }, { status: 400 });
      }
      data.rank = rank; // null clears it
    }
    if (tier_name && typeof tier_name === "string" && tier_name.trim()) {
      data.tier_name = tier_name.trim();
    }
    if (monetary_value !== undefined && !isNaN(Number(monetary_value))) {
      data.monetary_value = Number(monetary_value);
    }

    const count = await updateRows("tiers", data, sql`id = ${numId}`);
    if (count === 0) {
      return NextResponse.json({ error: "Tier not found" }, { status: 404 });
    }

    const updated = await queryOne(sql`SELECT ${TIER_COLUMNS} FROM tiers WHERE id = ${numId}`);

    return NextResponse.json({ data: updated });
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

    const tier = await queryOne(sql`SELECT id FROM tiers WHERE id = ${numId}`);
    if (!tier) {
      return NextResponse.json({ error: "Tier not found" }, { status: 404 });
    }

    // Mappings first, the tier last: if a step fails the tier is still there to retry
    await deleteRows("mapping_tier_name", sql`tier_id = ${numId}`);
    await deleteRows("tiers", sql`id = ${numId}`);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Tiers DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to delete tier" }, { status: 500 });
  }
}
