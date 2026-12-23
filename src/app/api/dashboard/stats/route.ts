import { NextResponse } from "next/server";
import { query, sql, userIdValue } from "@/lib/kdlDb";
import { getToken } from "@/lib/auth";
import { decodeJWT } from "@/util";

export async function GET() {
  try {
    const token: any = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    // Decode user id once for the tracked-events lookup
    let userId: number | string | undefined;
    try {
      userId = (decodeJWT(token) as any)?.id;
    } catch {
      // ignore decode errors
    }

    // -------------------------------------------------------------------
    // Run all independent reads in parallel. Each task owns its own error
    // handling and returns safe defaults so a single failing query can't
    // fail the whole dashboard.
    // -------------------------------------------------------------------
    const [eventCounts, sponsorCounts, tierDistribution, recentLogs, trackedEvents] =
      await Promise.all([
        // Event counts by status (one GROUP BY instead of four counts)
        (async () => {
          try {
            const groups = await query<{ status: string | null; count: number }>(
              sql`SELECT status, COUNT(*) AS count FROM events GROUP BY status`,
            );
            const countFor = (status: string) =>
              Number(groups.find((g) => g.status === status)?.count ?? 0);
            return {
              totalEvents: groups.reduce((sum, g) => sum + Number(g.count), 0),
              activeEvents: countFor("Active"),
              upcomingEvents: countFor("Upcoming"),
              completedEvents: countFor("Completed"),
            };
          } catch (err) {
            console.warn("Failed to fetch event counts", err);
            return { totalEvents: 0, activeEvents: 0, upcomingEvents: 0, completedEvents: 0 };
          }
        })(),

        // Sponsor counts (total and changed) in one GROUP BY
        (async () => {
          try {
            const groups = await query<{ changed: boolean | null; count: number }>(
              sql`SELECT changed, COUNT(*) AS count FROM sponsors GROUP BY changed`,
            );
            return {
              totalSponsors: groups.reduce((sum, g) => sum + Number(g.count), 0),
              changedSponsors: Number(groups.find((g) => g.changed === true)?.count ?? 0),
            };
          } catch (err) {
            console.warn("Failed to fetch sponsor counts", err);
            return { totalSponsors: 0, changedSponsors: 0 };
          }
        })(),

        // Tier distribution: direct tier match or mapped tier, else "Others"
        (async () => {
          const dist: Record<string, number> = {};
          try {
            const rows = await query<{ tier_name: string | null; count: number }>(sql`
              WITH sponsor_tiers AS (
                SELECT DISTINCT
                  s.id AS sponsor_id,
                  COALESCE(direct_tier.tier_name, mapped_tier.tier_name) AS tier_name
                FROM sponsors s
                LEFT JOIN tiers direct_tier
                  ON LOWER(TRIM(s.tier)) = LOWER(TRIM(direct_tier.tier_name))
                LEFT JOIN mapping_tier_name m
                  ON LOWER(TRIM(s.tier)) = LOWER(TRIM(m.found_name))
                LEFT JOIN tiers mapped_tier
                  ON mapped_tier.id = m.tier_id
              )
              SELECT
                COALESCE(tier_name, 'Others') AS tier_name,
                COUNT(*) AS count
              FROM sponsor_tiers
              GROUP BY COALESCE(tier_name, 'Others')
              ORDER BY count DESC
            `);
            for (const row of rows) {
              if (!row?.tier_name) continue;
              dist[row.tier_name] = Number(row.count) || 0;
            }
          } catch (err) {
            console.warn("Failed to compute tier distribution", err);
          }
          return dist;
        })(),

        // Five most recent scrape logs with their event
        (async () => {
          try {
            return await query(sql`
              SELECT
                sl.id,
                sl.event_id,
                sl.scraped_at,
                sl.summary,
                sl.changes_detected,
                e.id AS event_id_ref,
                e.name AS event_name,
                e.status AS event_status,
                e.location AS event_location
              FROM scrape_logs sl
              LEFT JOIN events e ON sl.event_id = e.id
              ORDER BY sl.scraped_at DESC
              LIMIT 5
            `);
          } catch (err) {
            console.warn("Failed to fetch scrape logs", err);
            return [] as any[];
          }
        })(),

        // Tracked events for this user with event data
        (async () => {
          if (!userId) return { ids: [] as number[], events: [] as any[] };
          try {
            const events = await query(sql`
              SELECT
                ue.event_id,
                e.id,
                e.name,
                e.status,
                e.location,
                e.description
              FROM user_events ue
              LEFT JOIN events e ON ue.event_id = e.id
              WHERE ue.user_id = ${userIdValue(userId)}
              LIMIT 10000
            `);
            return { ids: events.map((r) => Number(r.event_id)), events };
          } catch (err) {
            console.warn("Failed to fetch user events", err);
            return { ids: [] as number[], events: [] as any[] };
          }
        })(),
      ]);

    return NextResponse.json({
      ...eventCounts,
      totalSponsors: sponsorCounts.totalSponsors,
      changedSponsors: sponsorCounts.changedSponsors,
      tierDistribution,
      recentLogs,
      trackedEventsCount: trackedEvents.ids.length,
      trackedEventIds: trackedEvents.ids,
      trackedEvents: trackedEvents.events,
    });
  } catch (error: any) {
    console.error("Error fetching dashboard stats:", error);
    if (error.status === 401) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    return NextResponse.json({ error: "Failed to fetch dashboard stats" }, { status: 500 });
  }
}
