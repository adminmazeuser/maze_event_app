/**
 * Find an archived copy of a sponsor page for a past edition, using the
 * Wayback Machine's CDX index (web.archive.org).
 *
 * For edition year Y it looks at that year's snapshots and picks the latest
 * one on or before the target date (the edition's end date: the sponsor list
 * is most complete around the event), else the earliest one after it.
 * When the page URL contains another year (…/2026/sponsors) the same URL with
 * Y in its place is tried first.
 */

const CDX_URL = "https://web.archive.org/cdx/search/cdx";
const LOOKUP_TIMEOUT_MS = 25_000;

export interface ArchiveSnapshot {
  url: string; // https://web.archive.org/web/<timestamp>/<original>
  original: string;
  timestamp: string; // YYYYMMDDhhmmss
  date: string; // YYYY-MM-DD
  snapshots_in_year: number;
}

export class ArchiveLookupError extends Error {}

/** Candidate page URLs for year Y: the year-swapped URL first, then the URL as given. */
export function candidateUrls(url: string, year: number): string[] {
  const urls: string[] = [];
  const swapped = url.replace(/\b(19|20)\d{2}\b/g, String(year));
  if (swapped !== url) urls.push(swapped);
  urls.push(url);
  return urls;
}

const toDateString = (ts: string) => `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;

async function snapshotsFor(url: string, year: number): Promise<{ timestamp: string; original: string }[]> {
  const params = new URLSearchParams({
    url: url.replace(/^https?:\/\//i, ""),
    from: String(year),
    to: String(year),
    output: "json",
    fl: "timestamp,original,statuscode",
    filter: "statuscode:200",
    collapse: "timestamp:8", // one per day
  });
  let res: Response;
  try {
    res = await fetch(`${CDX_URL}?${params}`, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS) });
  } catch (error: any) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    throw new ArchiveLookupError(
      timedOut ? "The Wayback Machine did not answer in time. Try again." : "Could not reach the Wayback Machine.",
    );
  }
  if (!res.ok) throw new ArchiveLookupError(`The Wayback Machine returned ${res.status}. Try again later.`);
  const text = await res.text();
  if (!text.trim()) return [];
  let rows: string[][];
  try {
    rows = JSON.parse(text);
  } catch {
    throw new ArchiveLookupError("Unexpected answer from the Wayback Machine.");
  }
  return rows.slice(1).map(([timestamp, original]) => ({ timestamp, original }));
}

/**
 * @param url    the sponsor page (any edition's link)
 * @param year   the edition year to find
 * @param target the date the list should be closest to (YYYY-MM-DD), default 31 Dec
 */
export async function findArchivedSnapshot(
  url: string,
  year: number,
  target?: string,
): Promise<ArchiveSnapshot | null> {
  const targetTs = (target ? target.replace(/-/g, "") : `${year}1231`).padEnd(14, "9");
  for (const candidate of candidateUrls(url, year)) {
    const snaps = await snapshotsFor(candidate, year);
    if (snaps.length === 0) continue;
    const before = snaps.filter((s) => s.timestamp <= targetTs);
    const pick = before.length ? before[before.length - 1] : snaps[0];
    return {
      url: `https://web.archive.org/web/${pick.timestamp}/${pick.original}`,
      original: pick.original,
      timestamp: pick.timestamp,
      date: toDateString(pick.timestamp),
      snapshots_in_year: snaps.length,
    };
  }
  return null;
}
