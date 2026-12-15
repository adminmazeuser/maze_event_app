/**
 * Background jobs, started once per server from src/instrumentation.ts.
 *
 * Event status job: sets Upcoming / Active / Completed from each event's
 * dates. Runs once at startup and then daily (EVENT_STATUS_CRON, default
 * 00:01 in EVENT_TIMEZONE). Set EVENT_STATUS_CRON=off to disable it, e.g.
 * on extra replicas so only one server runs it.
 */

import cron from "node-cron";
import { EVENT_TIMEZONE, syncEventStatuses } from "./eventStatus";

const EVENT_STATUS_CRON = process.env.EVENT_STATUS_CRON || "1 0 * * *";

declare global {
  // Survive Next.js dev hot reloads without scheduling twice
  var __mazeEventsCronStarted: boolean | undefined;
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

export function startCronJobs() {
  if (globalThis.__mazeEventsCronStarted) return;
  globalThis.__mazeEventsCronStarted = true;

  if (EVENT_STATUS_CRON === "off") {
    console.log("[Cron:EventStatus] disabled (EVENT_STATUS_CRON=off)");
    return;
  }
  if (!cron.validate(EVENT_STATUS_CRON)) {
    console.error(`[Cron:EventStatus] invalid EVENT_STATUS_CRON "${EVENT_STATUS_CRON}", not scheduled`);
    return;
  }

  cron.schedule(EVENT_STATUS_CRON, () => runEventStatusJob("scheduled"), {
    timezone: EVENT_TIMEZONE,
  });
  console.log(`[Cron:EventStatus] scheduled "${EVENT_STATUS_CRON}" (${EVENT_TIMEZONE})`);

  // Catch up right away (server may have been down at the scheduled time)
  void runEventStatusJob("startup");
}
