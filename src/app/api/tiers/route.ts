import { NextRequest, NextResponse } from "next/server";
import { prisma, createWithNextId, equalsIgnoreCase, serialize } from "@/lib/prisma";
import { getToken } from "@/lib/auth";

const tierSelect = {
  id: true,
  tier_name: true,
  monetary_value: true,
  created_at: true,
  updated_at: true,
} as const;

// GET /api/tiers — list all tiers ordered by monetary_value desc
export async function GET() {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const tiers = await prisma.tiers.findMany({
      select: tierSelect,
      orderBy: { monetary_value: { sort: "desc", nulls: "first" } },
    });

    return NextResponse.json({ data: serialize(tiers) });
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

    const name = tier_name.trim();

    // Check uniqueness (case-insensitive)
    const duplicate = await prisma.tiers.findFirst({
      where: { tier_name: equalsIgnoreCase(name) },
      select: { id: true },
    });
    if (duplicate) {
      return NextResponse.json({ error: "A tier with that name already exists" }, { status: 400 });
    }

    const now = new Date();
    const newTier = await createWithNextId(prisma.tiers, (id) =>
      prisma.tiers.create({
        data: {
          id,
          tier_name: name,
          monetary_value: Number(monetary_value),
          created_at: now,
          updated_at: now,
        },
        select: tierSelect,
      }),
    );

    return NextResponse.json({ data: serialize(newTier) }, { status: 201 });
  } catch (error) {
    console.error("[Tiers POST] Error:", error);
    return NextResponse.json({ error: "Failed to create tier" }, { status: 500 });
  }
}
