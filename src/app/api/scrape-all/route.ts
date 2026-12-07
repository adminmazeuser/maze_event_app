import { NextRequest, NextResponse } from "next/server";
import { pgDb } from "@/lib/db";
import { getToken } from "@/lib/auth";
import { getKamanClient } from "@/lib/kaman";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

interface ScrapeSummary {
  eventId: string | number;
  eventName: string;
  status: "scraped" | "skipped" | "error";
  reason?: string;
  changes?: {
    added: number;
    modified: number;
    removed: number;
  };
  summary?: string;
}

export async function POST(request: NextRequest) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    console.log(`[ScrapeAll] === START === lakehouse=${KDL_LAKEHOUSE}`);

    const kaman = getKamanClient(token);

    // Fetch all events
    console.log(`[ScrapeAll] Fetching all events...`);
    const eventsResult = await pgDb.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "events",
    });

    const allEvents: any[] = eventsResult.data || [];
    console.log(`[ScrapeAll] Found ${allEvents.length} total events`);

    const today = new Date();
    today.setHours(0, 0, 0, 0); // Set to start of today

    const summaries: ScrapeSummary[] = [];
    let totalScraped = 0;
    let totalSkipped = 0;
    let totalAdded = 0;
    let totalModified = 0;
    let totalRemoved = 0;

    // Process each event
    for (const event of allEvents) {
      const eventId = event.id;
      const eventName = event.name;
      const endDateStr = event.end_date;
      const sponsorUrl = event.sponsors_portal_link;

      console.log(`[ScrapeAll] Processing event ${eventId}: "${eventName}"`);

      // Check end date
      if (!endDateStr) {
        console.log(`[ScrapeAll] Event ${eventId} has no end_date, skipping`);
        summaries.push({
          eventId,
          eventName,
          status: "skipped",
          reason: "No end date configured",
        });
        totalSkipped++;
        continue;
      }

      const endDate = new Date(endDateStr);
      endDate.setHours(0, 0, 0, 0); // Set to start of end date

      // Compare today with end date
      if (today > endDate) {
        console.log(
          `[ScrapeAll] Event ${eventId} end_date (${endDateStr}) is in the past, skipping`
        );
        summaries.push({
          eventId,
          eventName,
          status: "skipped",
          reason: `Event ended on ${endDateStr}`,
        });
        totalSkipped++;
        continue;
      }

      if (!sponsorUrl) {
        console.log(`[ScrapeAll] Event ${eventId} has no sponsors portal link, skipping`);
        summaries.push({
          eventId,
          eventName,
          status: "skipped",
          reason: "No sponsors portal link configured",
        });
        totalSkipped++;
        continue;
      }

      // Scrape this event
      try {
        console.log(`[ScrapeAll] Scraping event ${eventId}...`);
        const scrapeResponse = await fetch(
          `${process.env.NEXTAUTH_URL || 'http://localhost:3000'}/api/scrape`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Cookie: request.headers.get("cookie") || "",
            },
            body: JSON.stringify({ event_id: eventId }),
          }
        );

        if (!scrapeResponse.ok) {
          const errorData = await scrapeResponse.json();
          console.error(
            `[ScrapeAll] Scrape failed for event ${eventId}:`,
            errorData
          );
          summaries.push({
            eventId,
            eventName,
            status: "error",
            reason: errorData.error || "Scrape failed",
          });
          continue;
        }

        const scrapeData = await scrapeResponse.json();
        const { changes, summary } = scrapeData;

        console.log(
          `[ScrapeAll] Event ${eventId} scraped: added=${changes.added}, modified=${changes.modified}, removed=${changes.removed}`
        );

        summaries.push({
          eventId,
          eventName,
          status: "scraped",
          changes,
          summary,
        });

        totalScraped++;
        totalAdded += changes.added;
        totalModified += changes.modified;
        totalRemoved += changes.removed;
      } catch (error: any) {
        console.error(`[ScrapeAll] Error scraping event ${eventId}:`, error);
        summaries.push({
          eventId,
          eventName,
          status: "error",
          reason: error.message || "Unknown error",
        });
      }
    }

    console.log(
      `[ScrapeAll] === DONE === totalScraped=${totalScraped}, totalSkipped=${totalSkipped}, added=${totalAdded}, modified=${totalModified}, removed=${totalRemoved}`
    );

    return NextResponse.json({
      summaries,
      stats: {
        totalEvents: allEvents.length,
        totalScraped,
        totalSkipped,
        totalAdded,
        totalModified,
        totalRemoved,
      },
    });
  } catch (error: any) {
    console.error("[ScrapeAll] === ERROR ===", {
      message: error?.message,
      stack: error?.stack?.substring(0, 500),
    });
    return NextResponse.json(
      { error: "Failed to scrape all events" },
      { status: 500 }
    );
  }
}
