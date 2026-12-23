import { NextRequest, NextResponse } from "next/server";
import { equalsIgnoreCase, insertWithNextId, query, queryOne, sql } from "@/lib/kdlDb";
import { getToken } from "@/lib/auth";
import { parseRank } from "@/lib/series";

const TIER_COLUMNS = sql`id, tier_name, monetary_value, rank, created_at, updated_at`;

// GET /api/tiers — list all tiers: highest rank first (unranked last), then by monetary_value desc
export async function GET() {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const tiers = await query(
      sql`SELECT ${TIER_COLUMNS} FROM tiers ORDER BY rank DESC NULLS LAST, monetary_value DESC NULLS FIRST`,
    );

    return NextResponse.json({ data: tiers });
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
    // Rank orders the tiers for sponsor trends (higher = bigger sponsorship)
    const rank = parseRank(body?.rank);
    if (rank === false) {
      return NextResponse.json({ error: "rank must be a whole number from 1 to 100" }, { status: 400 });
    }

    if (!tier_name || typeof tier_name !== "string" || !tier_name.trim()) {
      return NextResponse.json({ error: "tier_name is required" }, { status: 400 });
    }
    if (monetary_value === undefined || monetary_value === null || isNaN(Number(monetary_value))) {
      return NextResponse.json({ error: "monetary_value must be a number" }, { status: 400 });
    }

    const name = tier_name.trim();

    // Check uniqueness (case-insensitive)
    const duplicate = await queryOne(
      sql`SELECT id FROM tiers WHERE ${equalsIgnoreCase(sql`tier_name`, name)} LIMIT 1`,
    );
    if (duplicate) {
      return NextResponse.json({ error: "A tier with that name already exists" }, { status: 400 });
    }

    const now = new Date();
    const id = await insertWithNextId("tiers", {
      tier_name: name,
      monetary_value: Number(monetary_value),
      rank,
      created_at: now,
      updated_at: now,
    });
    const newTier = await queryOne(sql`SELECT ${TIER_COLUMNS} FROM tiers WHERE id = ${id}`);

    return NextResponse.json({ data: newTier }, { status: 201 });
  } catch (error) {
    console.error("[Tiers POST] Error:", error);
    return NextResponse.json({ error: "Failed to create tier" }, { status: 500 });
  }
}
