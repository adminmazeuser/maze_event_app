import { NextRequest, NextResponse } from "next/server";
import { deleteRows, equalsIgnoreCase, insertWithNextId, query, queryOne, sql } from "@/lib/kdlDb";
import { getToken } from "@/lib/auth";

type Mapping = { id: number; found_name: string; tier_id: number; created_at: string };
type Tier = { id: number; tier_name: string; monetary_value: number | null };

/** Add tier_name / monetary_value to each mapping (LEFT JOIN tiers). */
async function withTierInfo(mappings: Mapping[]) {
  const tierIds = [...new Set(mappings.map((m) => m.tier_id))];
  const tiers = tierIds.length
    ? await query<Tier>(sql`SELECT id, tier_name, monetary_value FROM tiers WHERE id IN (${tierIds})`)
    : [];
  const tierById = new Map(tiers.map((t) => [t.id, t]));

  return mappings.map((m) => {
    const tier = tierById.get(m.tier_id);
    return {
      ...m,
      tier_name: tier?.tier_name ?? null,
      monetary_value: tier?.monetary_value ?? null,
    };
  });
}

// GET /api/tier-mapping — list all mapping_tier_name mappings joined with tiers
export async function GET() {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const mappings = await query<Mapping>(
      sql`SELECT id, found_name, tier_id, created_at FROM mapping_tier_name ORDER BY id DESC`,
    );

    return NextResponse.json({ data: await withTierInfo(mappings) });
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
    const name = found_name.trim();

    // Verify the target tier exists and the found_name isn't mapped yet
    const [tier, duplicate] = await Promise.all([
      queryOne<Tier>(sql`SELECT id, tier_name, monetary_value FROM tiers WHERE id = ${numTierId}`),
      queryOne(
        sql`SELECT id FROM mapping_tier_name WHERE ${equalsIgnoreCase(sql`found_name`, name)} LIMIT 1`,
      ),
    ]);
    if (!tier) {
      return NextResponse.json({ error: `Tier with id ${numTierId} not found` }, { status: 404 });
    }
    if (duplicate) {
      return NextResponse.json({ error: "A mapping for that found_name already exists" }, { status: 400 });
    }

    const id = await insertWithNextId("mapping_tier_name", {
      found_name: name,
      tier_id: numTierId,
      created_at: new Date(),
    });
    const mapping = await queryOne<Mapping>(
      sql`SELECT id, found_name, tier_id, created_at FROM mapping_tier_name WHERE id = ${id}`,
    );

    return NextResponse.json(
      {
        data: {
          ...mapping,
          tier_name: tier.tier_name,
          monetary_value: tier.monetary_value,
        },
      },
      { status: 201 },
    );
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

    await deleteRows("mapping_tier_name", equalsIgnoreCase(sql`found_name`, found_name.trim()));

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[TierMapping DELETE] Error:", error);
    return NextResponse.json({ error: "Failed to delete tier mapping" }, { status: 500 });
  }
}
