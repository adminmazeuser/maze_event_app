import { KamanApp } from "@yoctotta/kaman-sdk/app";

/**
 * Kaman SDK clients (@yoctotta/kaman-sdk). Server code only: the API key
 * is read from the server environment and must never reach the browser.
 * (No `server-only` import: the cron jobs started from instrumentation.ts
 * use this through kdlDb.ts, and that bundle is not a react-server one.)
 *
 * The SDK's own `kamanApp()` reads KAMAN_BASE_URL; this app already
 * configures the engine as KAMAN_API_URL (used by kaman.ts, kdlDb.ts and
 * authTokens.ts), so the clients here are built from that instead.
 *
 * Two kinds of client:
 * - `kamanForUser(token)`: acts as the signed-in user, with their session JWT.
 *   Kaman applies that user's grants, row-level security and column masks.
 *   The /api/kdl management routes use this one.
 * - `getKaman()`: acts as the owner of KAMAN_API_KEY. The app's own data
 *   layer (kdlDb.ts) uses this one.
 */

function kamanBaseUrl(): string {
  const raw = process.env.KAMAN_API_URL?.trim();
  if (!raw || !/^https?:\/\//i.test(raw)) {
    throw new Error("KAMAN_API_URL is not set to the Kaman engine URL (https://…)");
  }
  // The SDK appends /api/v1 itself.
  return raw.replace(/\/+$/, "");
}

let serviceClient: KamanApp | null = null;

/** The API-key client, created on first use so a build without env still works. */
export function getKaman(): KamanApp {
  if (!serviceClient) {
    const token = process.env.KAMAN_API_KEY?.trim();
    if (!token) throw new Error("KAMAN_API_KEY is not set");
    serviceClient = new KamanApp({ baseUrl: kamanBaseUrl(), token });
  }
  return serviceClient;
}

/** A client that acts as the user whose session token this is. */
export function kamanForUser(token: string): KamanApp {
  return new KamanApp({ baseUrl: kamanBaseUrl(), token });
}

export { KamanApiError } from "@yoctotta/kaman-sdk/app";
