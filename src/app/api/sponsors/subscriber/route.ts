import { NextRequest, NextResponse } from "next/server";
import { Sql, join, query, sql, userIdValue } from "@/lib/kdlDb";
import { getCachedKamanUser, getToken } from "@/lib/auth";

// Case-insensitive substring match on the sponsor's display name. The term
// keeps LIKE semantics (% and _ act as wildcards), as before.
const sponsorNameLike = (term: string) =>
  sql`LOWER(COALESCE(s.mapped_sponsor_name, s.name)) LIKE LOWER(${`%${term}%`})`;

/**
 * GET /api/sponsors/subscriber: the logged-in subscriber's sponsors (sponsors
 * of the events they subscribed to). Same logic as the old
 * /api/events-with-sponsors. Filters (unchanged): page, limit, sponsors, search
 * Subscribers only.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);

    const page = Number(searchParams.get("page") || 1);
    const limit = Number(searchParams.get("limit") || 10);
    const offset = (page - 1) * limit;

    // Multiple sponsor filter, e.g. ?sponsors=Google,Microsoft
    const sponsorNames =
      searchParams
        .get("sponsors")
        ?.split(",")
        .map((s) => s.trim())
        .filter(Boolean) || [];

    // Free-text search, e.g. ?search=goog
    const searchTerm = searchParams.get("search")?.trim() || "";

    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    // Read the user from the token: the SDK's users.getCurrentUser() calls
    // /api/auth/auth/userinfo, which no longer exists on Kaman.
    const kamanUser = (await getCachedKamanUser(token)) as any;
    const userId = kamanUser?.id;
    if (!userId) {
      return NextResponse.json({ error: "User ID not found" }, { status: 400 });
    }

    const roles: string[] = Array.isArray(kamanUser.roles)
      ? kamanUser.roles.map((r: any) => r.name)
      : [];
    if (!roles.includes("Subscriber")) {
      return NextResponse.json({ error: "Only subscribers can access this API" }, { status: 403 });
    }

    if (!(limit >= 0) || !(offset >= 0)) {
      return NextResponse.json({ error: "Invalid page or limit" }, { status: 400 });
    }

    const filters: Sql[] = [sql`ue.user_id = ${userIdValue(userId)}`];
    if (sponsorNames.length > 0) {
      filters.push(sql`(${join(sponsorNames.map(sponsorNameLike), " OR ")})`);
    }
    if (searchTerm) {
      filters.push(sponsorNameLike(searchTerm));
    }

    const rows = await query(sql`
      SELECT
        s.id,
        s.event_id,
        s.name,
        s.logo_url,
        COALESCE(t.tier_name, s.tier) AS tier,
        sp.website_url AS website_url,
        s.changed,
        COALESCE(sp.linkedin_url, s."linkdinUrl") AS "linkdinUrl",
        COALESCE(sp.email, s."contactEmail") AS "contactEmail",
        s.mapped_sponsor_name,
        s.created_at,
        s.updated_at,
        e.name AS event_name,
        e.location,
        e.start_date,
        e.end_date,
        e.status,
        ue.user_id,
        ue.subscribed_at,
        COUNT(*) OVER() AS total_count
      FROM sponsors s
      LEFT JOIN sponsor_profile sp ON sp.sponsor_id = s.id
      LEFT JOIN mapping_tier_name tm ON LOWER(s.tier) = LOWER(tm.found_name)
      LEFT JOIN tiers t ON tm.tier_id = t.id
      INNER JOIN events e ON s.event_id = e.id
      INNER JOIN user_events ue ON ue.event_id = e.id
      WHERE ${join(filters, " AND ")}
      ORDER BY s.id ASC
      LIMIT ${Math.round(limit)}
      OFFSET ${Math.round(offset)}
    `);

    const total = rows.length > 0 ? Number(rows[0].total_count || 0) : 0;
    const sponsors = rows.map(({ total_count, ...rest }) => rest);

    return NextResponse.json({
      sponsors,
      filters: {
        sponsors: sponsorNames,
      },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      meta: {
        userId,
      },
    });
  } catch (error: any) {
    console.error("[Sponsors Subscriber GET] Error:", error);

    return NextResponse.json(
      {
        error: error?.status === 401 ? "Authentication required" : "Failed to retrieve sponsors",
        details: error?.message || "Unknown error",
      },
      { status: error?.status || 500 },
    );
  }
}
