import { NextResponse } from "next/server";
import { executeSQL } from "@/lib/kdl";
import { getToken } from "@/lib/auth";

const SCHEMA = "main";

// GET /api/sponsor-tiers — return distinct non-null tier values from the sponsors table
export async function GET() {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const sql = `
      SELECT DISTINCT tier
      FROM "${SCHEMA}"."sponsors"
      WHERE tier IS NOT NULL AND tier <> ''
      ORDER BY tier ASC
    `;

    const result = await executeSQL<{ tier: string }>(token, sql);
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
