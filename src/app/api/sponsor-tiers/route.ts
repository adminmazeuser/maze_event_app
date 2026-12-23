import { NextResponse } from "next/server";
import { query, sql } from "@/lib/kdlDb";
import { getToken } from "@/lib/auth";

// GET /api/sponsor-tiers — return distinct non-null sponsor tier values that
// are NOT already defined as a canonical tier_name in the tiers table.
export async function GET() {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    // Case-insensitive anti-join against tiers
    const rows = await query<{ tier: string | null }>(sql`
      SELECT DISTINCT s.tier
      FROM sponsors s
      WHERE s.tier IS NOT NULL AND s.tier <> ''
        AND NOT EXISTS (
          SELECT 1
          FROM tiers t
          WHERE LOWER(t.tier_name) = LOWER(s.tier)
        )
      ORDER BY s.tier ASC
    `);

    const tiers = rows.map((row) => String(row.tier ?? "")).filter(Boolean);

    return NextResponse.json({ data: tiers });
  } catch (error) {
    console.error("[SponsorTiers GET] Error:", error);
    return NextResponse.json({ error: "Failed to fetch sponsor tiers" }, { status: 500 });
  }
}
