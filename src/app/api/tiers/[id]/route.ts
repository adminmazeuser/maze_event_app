import { NextRequest, NextResponse } from "next/server";
import { prisma, serialize } from "@/lib/prisma";
import { getToken } from "@/lib/auth";

const tierSelect = {
  id: true,
  tier_name: true,
  monetary_value: true,
  created_at: true,
  updated_at: true,
} as const;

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

    const data: { updated_at: Date; tier_name?: string; monetary_value?: number } = {
      updated_at: new Date(),
    };
    if (tier_name && typeof tier_name === "string" && tier_name.trim()) {
      data.tier_name = tier_name.trim();
    }
    if (monetary_value !== undefined && !isNaN(Number(monetary_value))) {
      data.monetary_value = Number(monetary_value);
    }

    // updateMany returns a count instead of throwing when the id is missing
    const { count } = await prisma.tiers.updateMany({ where: { id: numId }, data });
    if (count === 0) {
      return NextResponse.json({ error: "Tier not found" }, { status: 404 });
    }

    const updated = await prisma.tiers.findUnique({ where: { id: numId }, select: tierSelect });

    return NextResponse.json({ data: serialize(updated) });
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

    // Delete the mappings and the tier together, or neither
    const deleted = await prisma.$transaction(async (tx) => {
      const { count } = await tx.tiers.deleteMany({ where: { id: numId } });
      if (count === 0) return false;
      await tx.mapping_tier_name.deleteMany({ where: { tier_id: numId } });
      return true;
    });

    if (!deleted) {
      return NextResponse.json({ error: "Tier not found" }, { status: 404 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[Tiers DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to delete tier" }, { status: 500 });
  }
}
