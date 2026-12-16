/**
 * Scrape every event's sponsor page, one event at a time.
 *
 * Used by POST /api/scrape-all (the "scrape all" action, as the logged-in
 * user) and by the nightly cron job (src/lib/cron.ts, with KAMAN_API_KEY).
 * Each event goes through POST /api/scrape, the same path as the Scrape
 * button, so the scraping itself is unchanged.
 *
 * Skipped: events without a sponsor page link (nothing to scrape), and, unless
 * includeEnded is set, events that have already ended. The nightly cron sets
 * includeEnded, so it scrapes every event that has a link; the "scrape all"
 * button keeps skipping ended events.
 */

import { prisma, serialize } from "./prisma";
import { todayInEventTimezone } from "./eventStatus";

export interface ScrapeSummary {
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

export interface ScrapeAllResult {
  summaries: ScrapeSummary[];
  stats: {
    totalEvents: number;
    totalScraped: number;
    totalSkipped: number;
    totalErrors: number;
    totalAdded: number;
    totalModified: number;
    totalRemoved: number;
  };
}

/** Base URL this server can reach itself on (for the /api/scrape calls). */
export function internalBaseUrl(): string {
  return (
    process.env.INTERNAL_APP_URL ||
    process.env.NEXTAUTH_URL ||
    `http://127.0.0.1:${process.env.PORT || 3000}`
  ).replace(/\/$/, "");
}

/**
 * @param authHeaders how /api/scrape is authenticated: the user's Cookie
 *                    header, or `Authorization: Bearer <KAMAN_API_KEY>`
 * @param logTag      prefix for log lines
 * @param options.includeEnded  also scrape events whose end date has passed
 */
export async function scrapeAllEvents(
  authHeaders: Record<string, string>,
  logTag = "[ScrapeAll]",
  options: { includeEnded?: boolean } = {},
): Promise<ScrapeAllResult> {
  console.log(`${logTag} === START ===`);

  // end_date serialized as "YYYY-MM-DD", as before
  const allEvents = serialize<
    { id: number; name: string; end_date: string; sponsors_portal_link: string | null }[]
  >(
    await prisma.events.findMany({
      select: { id: true, name: true, end_date: true, sponsors_portal_link: true },
      orderBy: { id: "asc" },
    }),
  );
  console.log(`${logTag} Found ${allEvents.length} total events`);

  // Calendar date in EVENT_TIMEZONE (the server may run in UTC)
  const today = todayInEventTimezone();

  const summaries: ScrapeSummary[] = [];
  let totalScraped = 0;
  let totalSkipped = 0;
  let totalErrors = 0;
  let totalAdded = 0;
  let totalModified = 0;
  let totalRemoved = 0;

  const scrapeUrl = `${internalBaseUrl()}/api/scrape`;

  for (const event of allEvents) {
    const eventId = event.id;
    const eventName = event.name;
    const endDateStr = event.end_date;
    const sponsorUrl = event.sponsors_portal_link;

    if (!endDateStr) {
      summaries.push({ eventId, eventName, status: "skipped", reason: "No end date configured" });
      totalSkipped++;
      continue;
    }

    const endDate = new Date(`${endDateStr}T00:00:00Z`);

    if (!options.includeEnded && today > endDate) {
      summaries.push({ eventId, eventName, status: "skipped", reason: `Event ended on ${endDateStr}` });
      totalSkipped++;
      continue;
    }

    if (!sponsorUrl) {
      summaries.push({ eventId, eventName, status: "skipped", reason: "No sponsors portal link configured" });
      totalSkipped++;
      continue;
    }

    try {
      console.log(`${logTag} Scraping event ${eventId} "${eventName}"...`);
      const scrapeResponse = await fetch(scrapeUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({ event_id: eventId }),
      });

      if (!scrapeResponse.ok) {
        const errorData = await scrapeResponse.json().catch(() => ({}));
        console.error(`${logTag} Scrape failed for event ${eventId} (${scrapeResponse.status}):`, errorData?.error);
        summaries.push({ eventId, eventName, status: "error", reason: errorData?.error || "Scrape failed" });
        totalErrors++;
        continue;
      }

      const { changes, summary } = await scrapeResponse.json();
      console.log(
        `${logTag} Event ${eventId} scraped: added=${changes.added}, modified=${changes.modified}, removed=${changes.removed}`,
      );
      summaries.push({ eventId, eventName, status: "scraped", changes, summary });
      totalScraped++;
      totalAdded += changes.added;
      totalModified += changes.modified;
      totalRemoved += changes.removed;
    } catch (error: any) {
      console.error(`${logTag} Error scraping event ${eventId}:`, error?.message || error);
      summaries.push({ eventId, eventName, status: "error", reason: error?.message || "Unknown error" });
      totalErrors++;
    }
  }

  console.log(
    `${logTag} === DONE === scraped=${totalScraped}, skipped=${totalSkipped}, errors=${totalErrors}, added=${totalAdded}, modified=${totalModified}, removed=${totalRemoved}`,
  );

  return {
    summaries,
    stats: {
      totalEvents: allEvents.length,
      totalScraped,
      totalSkipped,
      totalErrors,
      totalAdded,
      totalModified,
      totalRemoved,
    },
  };
}
