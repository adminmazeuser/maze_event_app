import { NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

export async function GET() {
  try {
    const token = await getToken();
    console.log(token,"==================>Token");
    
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

      // Fetch all sponsors to count by tier
      const allSponsorsResult = await kaman.kdl.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: "main",
        tableName: "sponsors",
        limit: 10000,
      });
      const allSponsors = (allSponsorsResult.data || []) as any[];
      tierDistribution = {};
      
      // Count sponsors by tier (actual tier names from database)
      allSponsors.forEach((sponsor: any) => {
        if (sponsor.tier) {
          tierDistribution[sponsor.tier] = (tierDistribution[sponsor.tier] || 0) + 1;
        }
      });
      
      console.log("Tier Distribution:", {
        totalSponsors: allSponsors.length,
        tierDistribution,
        sponsors: allSponsors.slice(0, 5).map((s: any) => ({ name: s.name, tier: s.tier }))
      });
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
    });
  } catch (error: any) {
    console.error("Error fetching dashboard stats:", error);
    if (error.status === 401) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    return NextResponse.json({ error: "Failed to fetch dashboard stats" }, { status: 500 });
  }
}
