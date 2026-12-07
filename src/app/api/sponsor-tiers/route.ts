import { NextResponse } from "next/server";
import { pgExecuteSQL } from "@/lib/db";

import { getToken } from "@/lib/auth";

const SCHEMA = "main";

// GET /api/sponsor-tiers — return distinct non-null sponsor tier values that
// are NOT already defined as a canonical tier_name in the tiers table.
export async function GET() {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const sql = `
      SELECT DISTINCT s.tier
      FROM "${SCHEMA}"."sponsors" s
      WHERE s.tier IS NOT NULL AND s.tier <> ''
        AND NOT EXISTS (
          SELECT 1
          FROM "${SCHEMA}"."tiers" t
          WHERE LOWER(t.tier_name) = LOWER(s.tier)
        )
      ORDER BY s.tier ASC
    `;

    const result = await pgExecuteSQL<{ tier: string }>(token, sql);
    const tiers = (result.data || []).map((row) => {
      const values = Object.values(row as Record<string, unknown>);
      return String(values[0] ?? "");
    }).filter(Boolean);

    return NextResponse.json({ data: tiers });
  } catch (error) {
    console.error("[SponsorTiers GET] Error:", error);
    return NextResponse.json({ error: "Failed to fetch sponsor tiers" }, { status: 500 });
  }
}
