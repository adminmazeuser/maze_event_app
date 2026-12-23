/**
 * Run "AI Populate" (sponsor profile scrape) for every sponsor, one at a time.
 *
 * Used by the nightly cron job (src/lib/cron.ts) right after the event
 * scrape. Each sponsor goes through POST /api/scrapProfile?sponsor_id=…, the
 * same path as the AI Populate button, so the profile scraping is unchanged.
 *
 * Stops early when the failure would repeat for every sponsor (credits
 * exhausted, Kaman login rejected, agent not found, no API key), instead of
 * making hundreds of calls that cannot succeed.
 */

import { query, sql } from "./kdlDb";
import { internalBaseUrl } from "./scrapeAll";

/** Agent failures that will not go away for the next sponsor in this run. */
const STOP_REASONS = new Set([
  "credits_exhausted",
  "kaman_auth",
  "kaman_forbidden",
  "agent_not_found",
  "kaman_not_configured",
]);

export interface ScrapeAllProfilesStats {
  totalSponsors: number;
  processed: number;
  inserted: number;
  updated: number;
  unchanged: number;
  failed: number;
  /** Set when the run ended early; says why */
  stoppedReason?: string;
}

/**
 * @param authHeaders how /api/scrapProfile is authenticated, e.g.
 *                    `Authorization: Bearer <KAMAN_API_KEY>`
 * @param logTag      prefix for log lines
 */
export async function scrapeAllSponsorProfiles(
  authHeaders: Record<string, string>,
  logTag = "[ScrapeProfiles]",
): Promise<ScrapeAllProfilesStats> {
  console.log(`${logTag} === START ===`);

  // Read the list after the event scrape, so newly found sponsors are included
  const sponsors = await query<{ id: number; name: string }>(
    sql`SELECT id, name FROM sponsors ORDER BY id ASC`,
  );
  console.log(`${logTag} Found ${sponsors.length} sponsors`);

  const stats: ScrapeAllProfilesStats = {
    totalSponsors: sponsors.length,
    processed: 0,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    failed: 0,
  };

  const baseUrl = `${internalBaseUrl()}/api/scrapProfile`;

  for (const [index, sponsor] of sponsors.entries()) {
    const position = `${index + 1}/${sponsors.length}`;
    stats.processed++;
    try {
      const response = await fetch(`${baseUrl}?sponsor_id=${sponsor.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        stats.failed++;
        console.error(
          `${logTag} ${position} sponsor ${sponsor.id} "${sponsor.name}" failed (${response.status}): ${data?.error ?? "no details"}`,
        );
        if (response.status === 401 || STOP_REASONS.has(data?.reason)) {
          stats.stoppedReason = data?.error || `HTTP ${response.status}`;
          console.error(`${logTag} Stopping early: ${stats.stoppedReason}`);
          break;
        }
        continue;
      }

      stats.inserted += data.inserted ?? 0;
      stats.updated += data.updated ?? 0;
      stats.failed += data.failed ?? 0;
      if (!data.inserted && !data.updated && !data.failed) stats.unchanged++;
      console.log(
        `${logTag} ${position} sponsor ${sponsor.id} "${sponsor.name}": inserted=${data.inserted ?? 0} updated=${data.updated ?? 0} failed=${data.failed ?? 0}`,
      );
    } catch (error) {
      stats.failed++;
      console.error(
        `${logTag} ${position} sponsor ${sponsor.id} "${sponsor.name}" error:`,
        (error as Error)?.message ?? error,
      );
    }
  }

  console.log(
    `${logTag} === DONE === processed=${stats.processed}/${stats.totalSponsors} inserted=${stats.inserted} updated=${stats.updated} unchanged=${stats.unchanged} failed=${stats.failed}${stats.stoppedReason ? ` | stopped early: ${stats.stoppedReason}` : ""}`,
  );
  return stats;
}
