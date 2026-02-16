import { NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "maze_events";

export async function GET() {
  try {
    const token = await getToken();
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

    // Fetch sponsors stats
    let totalSponsors = 0;
    let changedSponsors = 0;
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
      totalSponsors,
      changedSponsors,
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
