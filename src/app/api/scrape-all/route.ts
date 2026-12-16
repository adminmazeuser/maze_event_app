import { NextRequest, NextResponse } from "next/server";
import { getToken } from "@/lib/auth";
import { scrapeAllEvents } from "@/lib/scrapeAll";

/**
 * POST /api/scrape-all — scrape every running/upcoming event that has a
 * sponsor page link, as the logged-in user. The same job runs every night
 * on its own (src/lib/cron.ts).
 */
export async function POST(request: NextRequest) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    // Each event is scraped through /api/scrape as this user
    const result = await scrapeAllEvents({ Cookie: request.headers.get("cookie") || "" });
    return NextResponse.json(result);
  } catch (error: any) {
    console.error("[ScrapeAll] === ERROR ===", {
      message: error?.message,
      stack: error?.stack?.substring(0, 500),
    });
    return NextResponse.json({ error: "Failed to scrape all events" }, { status: 500 });
  }
}
