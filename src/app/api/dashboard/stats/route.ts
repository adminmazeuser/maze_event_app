import { NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { getCachedKamanUser, getToken } from "@/lib/auth";
import { decodeJWT } from "@/util";
import { executeSQL } from "@/lib/kdl";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

export async function GET() {
  try {
    const token:any = await getToken();
     const kamanUser = await getCachedKamanUser(token); 
    console.log(token,"==================>Token");
    console.log("==============>kamanUser================")
    console.log(kamanUser)
    console.log("==============>kamanUser================")

    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const kaman = getKamanClient(token);

    // Fetch events stats
    const eventsResult = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "events",
    });
    const events = (eventsResult.data || []) as any[];
    const totalEvents = events.length;
    const activeEvents = events.filter((e: any) => e.status === "Active").length;
    const upcomingEvents = events.filter((e: any) => e.status === "Upcoming").length;
    const completedEvents = events.filter((e: any) => e.status === "Completed").length;

    // Fetch sponsors stats
    let totalSponsors = 0;
    let changedSponsors = 0;
    let tierDistribution: Record<string, number> = {};
    try {
      const sponsorCountResult = await kaman.kdl.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: "main",
        tableName: "sponsors",
        columns: ["COUNT(*) AS total"],
      });
      totalSponsors = Number((sponsorCountResult.data?.[0] as any)?.total || 0);

      const changedResult = await kaman.kdl.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: "main",
        tableName: "sponsors",
        columns: ["COUNT(*) AS total"],
        where: "changed = true",
      });
      changedSponsors = Number((changedResult.data?.[0] as any)?.total || 0);

      // Count, per canonical tier, how many found_name variants are mapped to it.
      // tiers (canonical)  ←  mapping_tier_name.tier_id  (no sponsors join)
      tierDistribution = {};
      try {
        const tierGroupSql = `
          SELECT t.tier_name AS tier_name, COUNT(m.id) AS count
          FROM "main"."tiers" t
          LEFT JOIN "main"."mapping_tier_name" m ON m.tier_id = t.id
          GROUP BY t.tier_name
        `;
        const tierGroupResult = await executeSQL<{ tier_name: string; count: number | string }>(
          token,
          tierGroupSql,
        );
        for (const row of tierGroupResult.data || []) {
          if (!row?.tier_name) continue;
          tierDistribution[row.tier_name] = Number(row.count) || 0;
        }

        // Count distinct sponsor.tier values that have no mapping in mapping_tier_name
        const othersSql = `
          SELECT COUNT(DISTINCT s.tier) AS count
          FROM "main"."sponsors" s
          LEFT JOIN "main"."mapping_tier_name" m ON s.tier = m.found_name
          WHERE s.tier IS NOT NULL AND s.tier <> '' AND m.id IS NULL
        `;
        const othersResult = await executeSQL<{ count: number | string }>(token, othersSql);
        const othersCount = Number(othersResult.data?.[0]?.count) || 0;
        tierDistribution["Others"] = othersCount;
      } catch (err) {
        console.warn("Failed to compute mapped tier distribution", err);
      }

      console.log("Tier Distribution (mapped):", tierDistribution);
    } catch {
      // sponsors table may not exist yet
    }

    // Fetch recent scrape logs
    let recentLogs: any[] = [];
    try {
      const logsResult = await kaman.kdl.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: "main",
        tableName: "scrape_logs",
        orderBy: "scraped_at DESC",
        limit: 5,
      });
      recentLogs = (logsResult.data || []) as any[];
    } catch {
      // scrape_logs table may not exist yet
    }

    // If token exists, decode user id and fetch subscriber tracked events count
    let trackedEventsCount = 0;
    let trackedEventIds: number[] = [];
    try {
      const token = await getToken();
      if (token) {
        const decoded: any = decodeJWT(token);
        const userId = decoded?.id;
        if (userId) {
          try {
            const userEventsResult = await kaman.kdl.query({
              lakeName: KDL_LAKEHOUSE,
              schemaName: "main",
              tableName: "user_events",
              columns: ["event_id"],
              where: `user_id = ${userId}`,
              limit: 10000,
            });

          console.log("======================userEventsResult==========================")
          console.log(userEventsResult)
          console.log("======================userEventsResult==========================")

            const rows = (userEventsResult.data || []) as any[];
            trackedEventIds = rows.map((r) => Number(r.event_id));
            trackedEventsCount = trackedEventIds.length;
          } catch (err) {
            // ignore if table doesn't exist or query fails
            console.warn("Failed to fetch user_events for tracked count", err);
          }
        }
      }
    } catch (err) {
      // ignore token/decode errors
    }

    return NextResponse.json({
      totalEvents,
      activeEvents,
      upcomingEvents,
      completedEvents,
      totalSponsors,
      changedSponsors,
      tierDistribution,
      recentLogs,
      events,
      trackedEventsCount,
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
