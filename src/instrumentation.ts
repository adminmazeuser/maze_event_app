/**
 * Runs once when the Next.js server starts.
 * Starts the background cron jobs (see src/lib/cron.ts) on the Node.js server only.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startCronJobs } = await import("./lib/cron");
    startCronJobs();
  }
}
