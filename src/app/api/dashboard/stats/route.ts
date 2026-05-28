import { NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";
import { decodeJWT } from "@/util";
import { executeSQL } from "@/lib/kdl";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

export async function GET() {
  try {
    const token: any = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const kaman = getKamanClient(token);

    // Decode user id once for the tracked-events lookup
    let userId: number | string | undefined;
    try {
      userId = (decodeJWT(token) as any)?.id;
    } catch {
      // ignore decode errors
    }

    // -------------------------------------------------------------------
    // Run all independent reads in parallel. Each task owns its own error
    // handling and returns safe defaults so a single missing table can't
    // fail the whole dashboard.
    // -------------------------------------------------------------------
    const [events, sponsorCounts, tierDistribution, recentLogs, trackedEventIds] =
      await Promise.all([
        // Events (no try/catch: a failure here should 500 the request)
        (async () => {
          const eventsResult = await kaman.kdl.query({
            lakeName: KDL_LAKEHOUSE,
            schemaName: "main",
            tableName: "events",
          });
          return (eventsResult.data || []) as any[];
        })(),

        // Sponsor counts — total + changed in a single query
        (async () => {
          try {
            const sql = `
              SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN changed = true THEN 1 ELSE 0 END) AS changed
              FROM "main"."sponsors"
            `;
            const res = await executeSQL<{
              total: number | string;
              changed: number | string;
            }>(token, sql);
            const row = res.data?.[0];
            return {
              totalSponsors: Number(row?.total) || 0,
              changedSponsors: Number(row?.changed) || 0,
            };
          } catch {
            // sponsors table may not exist yet
            return { totalSponsors: 0, changedSponsors: 0 };
          }
        })(),

        // Tier distribution — two independent JOIN queries in parallel
        (async () => {
  const dist: Record<string, number> = {};

  try {
    const tierDistributionSql = `
      WITH sponsor_tiers AS (
        SELECT DISTINCT
          s.id AS sponsor_id,

          COALESCE(
            direct_tier.tier_name,
            mapped_tier.tier_name
          ) AS tier_name

        FROM "main"."sponsors" s

        -- Direct tier match
        LEFT JOIN "main"."tiers" direct_tier
          ON LOWER(TRIM(s.tier)) =
             LOWER(TRIM(direct_tier.tier_name))

        -- Mapping match
        LEFT JOIN "main"."mapping_tier_name" m
          ON LOWER(TRIM(s.tier)) =
             LOWER(TRIM(m.found_name))

        LEFT JOIN "main"."tiers" mapped_tier
          ON mapped_tier.id = m.tier_id
      )

      SELECT
        COALESCE(tier_name, 'Others') AS tier_name,
        COUNT(*) AS count
      FROM sponsor_tiers
      GROUP BY COALESCE(tier_name, 'Others')
      ORDER BY count DESC
    `;

    const result = await executeSQL<{
      tier_name: string;
      count: number | string;
    }>(token, tierDistributionSql);

    for (const row of result.data || []) {
      if (!row?.tier_name) continue;
      dist[row.tier_name] = Number(row.count) || 0;
    }
  } catch (err) {
    console.warn("Failed to compute tier distribution", err);
  }

  return dist;
})(),

        // Recent scrape logs
        (async () => {
          try {
            const logsResult = await kaman.kdl.query({
              lakeName: KDL_LAKEHOUSE,
              schemaName: "main",
              tableName: "scrape_logs",
              orderBy: "scraped_at DESC",
              limit: 5,
            });
            return (logsResult.data || []) as any[];
          } catch {
            // scrape_logs table may not exist yet
            return [] as any[];
          }
        })(),

        // Tracked events for this user
        (async () => {
          if (!userId) return [] as number[];
          try {
            const userEventsResult = await kaman.kdl.query({
              lakeName: KDL_LAKEHOUSE,
              schemaName: "main",
              tableName: "user_events",
              columns: ["event_id"],
              where: `user_id = ${userId}`,
              limit: 10000,
            });
            const rows = (userEventsResult.data || []) as any[];
            return rows.map((r) => Number(r.event_id));
          } catch (err) {
            console.warn("Failed to fetch user_events for tracked count", err);
            return [] as number[];
          }
        })(),
      ]);

    const totalEvents = events.length;
    const activeEvents = events.filter((e: any) => e.status === "Active").length;
    const upcomingEvents = events.filter((e: any) => e.status === "Upcoming").length;
    const completedEvents = events.filter((e: any) => e.status === "Completed").length;

    return NextResponse.json({
      totalEvents,
      activeEvents,
      upcomingEvents,
      completedEvents,
      totalSponsors: sponsorCounts.totalSponsors,
      changedSponsors: sponsorCounts.changedSponsors,
      tierDistribution,
      recentLogs,
      events,
      trackedEventsCount: trackedEventIds.length,
      trackedEventIds,
    });
  } catch (error: any) {
    console.error("Error fetching dashboard stats:", error);
    if (error.status === 401) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    return NextResponse.json({ error: "Failed to fetch dashboard stats" }, { status: 500 });
  }
}
