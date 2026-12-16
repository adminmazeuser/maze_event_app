/**
 * Background jobs, started once per server from src/instrumentation.ts.
 * Times are in EVENT_TIMEZONE (default Asia/Kolkata).
 *
 * Event status job: sets Upcoming / Active / Completed from each event's
 * dates. Runs once at startup and then daily (EVENT_STATUS_CRON, default
 * 00:01). Set EVENT_STATUS_CRON=off to disable it.
 *
 * Sponsor scrape job: scrapes the sponsor page of every event that has a
 * sponsor link (ended events included), daily at SCRAPE_ALL_CRON
 * (default 00:01). It runs without a logged-in
 * user, so it authenticates with KAMAN_API_KEY. Set SCRAPE_ALL_CRON=off to
 * disable it. Not run at startup, so restarts don't trigger a full scrape.
 *
 * Sponsor profile job (COMMENTED OUT for now): when the event scrape
 * finishes, the same job runs "AI Populate" (sponsor profile scrape) for
 * every sponsor, also with KAMAN_API_KEY. SCRAPE_PROFILES_CRON=off disables it.
 *
 * With more than one server/replica, turn both jobs off on all but one.
 */

import cron from "node-cron";
import { EVENT_TIMEZONE, syncEventStatuses } from "./eventStatus";
import { scrapeAllEvents } from "./scrapeAll";
// Sponsor profile cron: commented out for now (code kept in ./scrapeAllProfiles)
// import { scrapeAllSponsorProfiles } from "./scrapeAllProfiles";

const EVENT_STATUS_CRON = process.env.EVENT_STATUS_CRON || "1 0 * * *";
const SCRAPE_ALL_CRON = process.env.SCRAPE_ALL_CRON || "1 0 * * *";
// const SCRAPE_PROFILES_ENABLED = process.env.SCRAPE_PROFILES_CRON !== "off";

declare global {
  // Survive Next.js dev hot reloads without scheduling twice
  var __mazeEventsCronStarted: boolean | undefined;
  // A scrape run takes hours; never start a second one on top of it
  var __mazeEventsScrapeRunning: boolean | undefined;
}

async function runEventStatusJob(trigger: string) {
  try {
    const result = await syncEventStatuses();
    console.log(
      `[Cron:EventStatus] ${trigger} | today=${result.today} | updated=${result.total} (upcoming=${result.upcoming}, active=${result.active}, completed=${result.completed})`,
    );
  } catch (error) {
    console.error(`[Cron:EventStatus] ${trigger} failed:`, (error as Error)?.message ?? error);
  }
}

async function runScrapeAllJob(trigger: string) {
  if (globalThis.__mazeEventsScrapeRunning) {
    console.warn(`[Cron:ScrapeAll] ${trigger} skipped: the previous run is still going`);
    return;
  }
  const apiKey = process.env.KAMAN_API_KEY;
  if (!apiKey) {
    console.error(`[Cron:ScrapeAll] ${trigger} skipped: KAMAN_API_KEY is not set`);
    return;
  }

  globalThis.__mazeEventsScrapeRunning = true;
  const authHeaders = { Authorization: `Bearer ${apiKey}` };
  try {
    // 1. Sponsor lists of all events
    const startedAt = Date.now();
    try {
      const { stats } = await scrapeAllEvents(authHeaders, "[Cron:ScrapeAll]", { includeEnded: true });
      console.log(
        `[Cron:ScrapeAll] ${trigger} finished in ${minutesSince(startedAt)} min | events=${stats.totalEvents} scraped=${stats.totalScraped} skipped=${stats.totalSkipped} errors=${stats.totalErrors} | added=${stats.totalAdded} modified=${stats.totalModified}`,
      );
    } catch (error) {
      console.error(`[Cron:ScrapeAll] ${trigger} failed:`, (error as Error)?.message ?? error);
    }

    // Sponsor profile step: commented out for now. To turn it on again,
    // uncomment this block and the two lines at the top of the file.
    // // 2. Then the profile of every sponsor (AI Populate), even if step 1 had errors
    // if (!SCRAPE_PROFILES_ENABLED) {
    //   console.log(`[Cron:ScrapeProfiles] disabled (SCRAPE_PROFILES_CRON=off)`);
    //   return;
    // }
    // const profilesStartedAt = Date.now();
    // try {
    //   const stats = await scrapeAllSponsorProfiles(authHeaders, "[Cron:ScrapeProfiles]");
    //   console.log(
    //     `[Cron:ScrapeProfiles] ${trigger} finished in ${minutesSince(profilesStartedAt)} min | sponsors=${stats.processed}/${stats.totalSponsors} inserted=${stats.inserted} updated=${stats.updated} unchanged=${stats.unchanged} failed=${stats.failed}${stats.stoppedReason ? ` | stopped early: ${stats.stoppedReason}` : ""}`,
    //   );
    // } catch (error) {
    //   console.error(`[Cron:ScrapeProfiles] ${trigger} failed:`, (error as Error)?.message ?? error);
    // }
  } finally {
    globalThis.__mazeEventsScrapeRunning = false;
  }
}

function minutesSince(startedAt: number): string {
  return ((Date.now() - startedAt) / 60000).toFixed(1);
}

/** Schedule `job` at `expression`; returns false when disabled or invalid. */
function schedule(name: string, envName: string, expression: string, job: () => unknown): boolean {
  if (expression === "off") {
    console.log(`[Cron:${name}] disabled (${envName}=off)`);
    return false;
  }
  if (!cron.validate(expression)) {
    console.error(`[Cron:${name}] invalid ${envName} "${expression}", not scheduled`);
    return false;
  }
  cron.schedule(expression, job, { timezone: EVENT_TIMEZONE });
  console.log(`[Cron:${name}] scheduled "${expression}" (${EVENT_TIMEZONE})`);
  return true;
}

export function startCronJobs() {
  if (globalThis.__mazeEventsCronStarted) return;
  globalThis.__mazeEventsCronStarted = true;

  if (schedule("EventStatus", "EVENT_STATUS_CRON", EVENT_STATUS_CRON, () => runEventStatusJob("scheduled"))) {
    // Catch up right away (server may have been down at the scheduled time)
    void runEventStatusJob("startup");
  }

  schedule("ScrapeAll", "SCRAPE_ALL_CRON", SCRAPE_ALL_CRON, () => runScrapeAllJob("scheduled"));
}
