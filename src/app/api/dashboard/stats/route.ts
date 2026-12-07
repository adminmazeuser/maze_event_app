import { NextResponse } from "next/server";
import { pgDb, pgExecuteSQL, sqlText } from "@/lib/db";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";
import { decodeJWT } from "@/util";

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
    const [ eventCounts, sponsorCounts, tierDistribution, recentLogs, trackedEventIds] =
      await Promise.all([
        // Events
        // (async () => {
        //   const eventsResult = await pgDb.query({
        //     lakeName: KDL_LAKEHOUSE,
        //     schemaName: "main",
        //     tableName: "events",
        //   });
        //   return (eventsResult.data || []) as any[];
        // })(),

        // Event counts by status — using SQL
        (async () => {
          try {
            const sql = `
              SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END) AS activeEvents,
                SUM(CASE WHEN status = 'Upcoming' THEN 1 ELSE 0 END) AS upcomingEvents,
                SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completedEvents
              FROM "main"."events"
            `;
            const res = await pgExecuteSQL<{
              total: number | string;
              activeEvents: number | string;
              upcomingEvents: number | string;
              completedEvents: number | string;
            }>(token, sql);
            const row = res.data?.[0];
            return {
              totalEvents: Number(row?.total) || 0,
              activeEvents: Number(row?.activeEvents) || 0,
              upcomingEvents: Number(row?.upcomingEvents) || 0,
              completedEvents: Number(row?.completedEvents) || 0,
            };
          } catch (err) {
            console.warn("Failed to fetch event counts", err);
            return {
              totalEvents: 0,
              activeEvents: 0,
              upcomingEvents: 0,
              completedEvents: 0,
            };
          }
        })(),
        (async () => {
          try {
            const sql = `
              SELECT
                COUNT(*) AS total,
                SUM(CASE WHEN changed = true THEN 1 ELSE 0 END) AS changed
              FROM "main"."sponsors"
            `;
            const res = await pgExecuteSQL<{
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

    const result = await pgExecuteSQL<{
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

        // Recent scrape logs with event data
        (async () => {
          try {
            const sql = `
              SELECT
                sl.id,
                sl.event_id,
                sl.scraped_at,
                sl.summary,
                sl.changes_detected,
               
                e.id as event_id_ref,
                e.name as event_name,
                e.status as event_status,
                e.location as event_location,
              FROM "main"."scrape_logs" sl
              LEFT JOIN "main"."events" e ON sl.event_id = e.id
              ORDER BY sl.scraped_at DESC
              LIMIT 5
            `;
            const res = await pgExecuteSQL<any>(token, sql);
            return (res.data || []) as any[];
          } catch (err) {
            console.warn("Failed to fetch scrape logs", err);
            return [] as any[];
          }
        })(),

        // Tracked events for this user with event data
        (async () => {
          if (!userId) return { ids: [] as number[], events: [] as any[] };
          console.log("userid,",userId);
          
          try {
            const sql = `
              SELECT
                ue.event_id,
                e.id,
                e.name,
                e.status,
                e.location,
                e.description
              FROM "main"."user_events" ue
              LEFT JOIN "main"."events" e ON ue.event_id = e.id
              WHERE ue.user_id = ${sqlText(userId)}
              LIMIT 10000
            `;
            const res = await pgExecuteSQL<any>(token, sql);
            const rows = (res.data || []) as any[];
            const ids = rows.map((r) => Number(r.event_id));
            return { 
              ids, 
              events: rows 
            };
          } catch (err) {
            console.warn("Failed to fetch user events", err);
            return { ids: [] as number[], events: [] as any[] };
          }
        })(),
      ]);

    const totalEvents = eventCounts.totalEvents;
    const activeEvents = eventCounts.activeEvents;
    const upcomingEvents = eventCounts.upcomingEvents;
    const completedEvents = eventCounts.completedEvents;

    return NextResponse.json({
      totalEvents,
      activeEvents,
      upcomingEvents,
      completedEvents,
      totalSponsors: sponsorCounts.totalSponsors,
      changedSponsors: sponsorCounts.changedSponsors,
      tierDistribution,
      recentLogs,
      trackedEventsCount: trackedEventIds.ids.length,
      trackedEventIds: trackedEventIds.ids,
      trackedEvents: trackedEventIds.events,
    });
  } catch (error: any) {
    console.error("Error fetching dashboard stats:", error);
    if (error.status === 401) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    return NextResponse.json({ error: "Failed to fetch dashboard stats" }, { status: 500 });
  }
}
