/**
 * Sponsor trends across the yearly editions of an event series.
 *
 * Each edition is an event row (events.series_id = series, edition_year = year).
 * The same company is recognised across editions by:
 *   - its website domain (sponsor.com), unless the domain is generic or is
 *     shared by different names in one edition, or
 *   - its normalised name ("Acme Inc." = "ACME"), or
 *   - a manual merge (sponsor_mappings).
 *
 * Each year is compared with the previous year that has sponsors:
 *   new        in this year, never seen before
 *   returning  in this year, not in the previous one, but in an earlier one
 *   upgraded   in both, higher tier rank now
 *   downgraded in both, lower tier rank now
 *   changed    in both, tier differs but at least one tier has no rank
 *   retained   in both, same tier
 *   lost       in the previous year, not in this one, and this edition has started
 *   pending    as lost, but this edition hasn't started yet, so its list may still grow
 */

import { formatDate, query, queryOne, sql } from "./kdlDb";
import { todayInEventTimezone } from "./eventStatus";

export type TrendStatus =
  | "new"
  | "returning"
  | "upgraded"
  | "downgraded"
  | "changed"
  | "retained"
  | "lost"
  | "pending";

export interface SponsorYearEntry {
  sponsor_id: number;
  event_id: number;
  name: string;
  tier: string | null; // as scraped
  canonical_tier: string | null; // resolved via tier mapping / tiers
  rank: number | null;
  value: number | null;
}

export interface TrendSponsor {
  key: string;
  name: string;
  logo_url: string | null;
  website_url: string | null;
  domain: string | null;
  years: Record<number, SponsorYearEntry>;
  status: Record<number, TrendStatus>; // per compared year
}

export interface EditionInfo {
  event_id: number;
  name: string;
  start_date: string;
  end_date: string;
  status: string;
  sponsors_portal_link: string | null;
  sponsor_count: number;
}

export interface YearSummary {
  year: number;
  editions: EditionInfo[];
  started: boolean; // earliest edition of the year has started
  sponsor_count: number; // distinct companies
  estimated_value: number; // sum of tier values (unvalued tiers count 0)
  unvalued_count: number; // sponsors whose tier has no value
  tier_counts: Record<string, number>; // canonical tier (or "Other") → count
  compared_to: number | null; // previous year with sponsors
  counts: Record<TrendStatus, number> | null;
  count_delta: number | null;
  value_delta: number | null;
}

export interface SeriesTrends {
  series: { id: number; name: string; website_url: string | null; description: string | null };
  today: string;
  tiers: { name: string; rank: number | null; value: number | null }[];
  years: YearSummary[];
  sponsors: TrendSponsor[];
}

const EMPTY_COUNTS = (): Record<TrendStatus, number> => ({
  new: 0,
  returning: 0,
  upgraded: 0,
  downgraded: 0,
  changed: 0,
  retained: 0,
  lost: 0,
  pending: 0,
});

// ============================================================================
// Identity keys
// ============================================================================

const COMPANY_SUFFIXES =
  /\b(incorporated|inc|llc|llp|ltd|limited|pvt|private|corp|corporation|co|company|gmbh|plc|sa|ag|bv|nv|pte|pty|srl|spa)\b/g;

/** "Acme Technologies Pvt. Ltd." → "acmetechnologies" */
export function normalizeSponsorName(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ");
  const stripped = base.replace(COMPANY_SUFFIXES, " ").replace(/\s+/g, "");
  return stripped || base.replace(/\s+/g, "");
}

// Hosts that many unrelated companies share: never a company identity
const SHARED_HOSTS = new Set([
  "linkedin.com", "facebook.com", "twitter.com", "x.com", "instagram.com", "youtube.com",
  "youtu.be", "bit.ly", "google.com", "goo.gl", "medium.com", "wikipedia.org", "archive.org",
  "linktr.ee", "tinyurl.com", "t.co", "github.com", "github.io", "myshopify.com", "wixsite.com",
  "wordpress.com", "blogspot.com", "vercel.app", "netlify.app", "notion.site", "webflow.io",
  "carrd.co", "canva.site", "sites.google.com",
]);

const MULTI_PART_TLD = /^(co|com|org|net|gov|ac|edu|gen|firm|ind)\.[a-z]{2}$/;

/** Unwrap a Wayback Machine link: web.archive.org/web/2025…/https://acme.com → https://acme.com */
export function unwrapArchiveUrl(url: string): string {
  const m = url.match(/^https?:\/\/web\.archive\.org\/web\/[^/]+\/(.+)$/i);
  return m ? m[1] : url;
}

/** https://www.events.acme.co.uk/x → acme.co.uk (null for shared / invalid hosts) */
export function sponsorDomain(url: string | null | undefined): string | null {
  if (!url) return null;
  let host: string;
  try {
    const raw = unwrapArchiveUrl(url.trim());
    host = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch {
    return null;
  }
  host = host.replace(/^(www\d?|m)\./, "");
  const labels = host.split(".").filter(Boolean);
  if (labels.length < 2) return null;
  const lastTwo = labels.slice(-2).join(".");
  const domain = MULTI_PART_TLD.test(lastTwo) && labels.length >= 3 ? labels.slice(-3).join(".") : lastTwo;
  if (SHARED_HOSTS.has(domain) || SHARED_HOSTS.has(host)) return null;
  return domain;
}

class UnionFind {
  private parent = new Map<number, number>();
  find(x: number): number {
    let p = this.parent.get(x) ?? x;
    if (p !== x) {
      p = this.find(p);
      this.parent.set(x, p);
    }
    return p;
  }
  union(a: number, b: number) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }
}

// ============================================================================
// Trends
// ============================================================================

/** Lake numbers can arrive as strings or null: number, or null. */
export function numOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Year of a "YYYY-MM-DD" date (the lake stores dates as text). */
export function yearOfDate(date: string): number {
  return Number(String(date).slice(0, 4));
}

/**
 * The year an edition counts for: always its start date's year. The
 * edition_year column is written with the same value (see events POST/PUT)
 * but is not read back, so an event whose dates move changes year with them.
 */
export function editionYearOf(e: { start_date: string }): number {
  return yearOfDate(e.start_date);
}

type EditionRow = {
  id: number;
  name: string;
  start_date: string;
  end_date: string;
  status: string;
  sponsors_portal_link: string | null;
  edition_year: number | null;
};

type TierRow = { id: number; tier_name: string; rank: number | null; monetary_value: number | null };

export async function getSeriesTrends(seriesId: number): Promise<SeriesTrends | null> {
  const series = await queryOne<SeriesTrends["series"]>(
    sql`SELECT id, name, website_url, description FROM event_series WHERE id = ${seriesId}`,
  );
  if (!series) return null;

  const [eventRows, tierRows, tierMappings] = await Promise.all([
    query<EditionRow>(sql`
      SELECT id, name, start_date, end_date, status, sponsors_portal_link, edition_year
      FROM events
      WHERE series_id = ${seriesId}
      ORDER BY start_date ASC, id ASC
    `),
    query<TierRow>(sql`SELECT id, tier_name, rank, monetary_value FROM tiers`),
    query<{ found_name: string; tier_id: number }>(sql`SELECT found_name, tier_id FROM mapping_tier_name`),
  ]);
  const events = eventRows.map((e) => ({ ...e, id: Number(e.id), edition_year: numOrNull(e.edition_year) }));
  const tiers = tierRows
    .filter((t) => t.tier_name)
    .map((t) => ({ ...t, id: Number(t.id), rank: numOrNull(t.rank), monetary_value: numOrNull(t.monetary_value) }));

  const eventIds = events.map((e) => e.id);
  const sponsors = eventIds.length
    ? (
        await query<{
          id: number;
          event_id: number;
          name: string;
          tier: string | null;
          logo_url: string | null;
          website_url: string | null;
        }>(sql`
          SELECT id, event_id, name, tier, logo_url, website_url
          FROM sponsors
          WHERE event_id IN (${eventIds})
          ORDER BY id ASC
        `)
      )
        .filter((s) => s.name)
        .map((s) => ({ ...s, id: Number(s.id), event_id: Number(s.event_id) }))
    : [];
  const sponsorIds = sponsors.map((s) => s.id);
  const merges = sponsorIds.length
    ? (
        await query<{ received_sponsor_id: number; mapped_sponsor_id: number }>(sql`
          SELECT received_sponsor_id, mapped_sponsor_id
          FROM sponsor_mappings
          WHERE received_sponsor_id IN (${sponsorIds}) AND mapped_sponsor_id IN (${sponsorIds})
        `)
      ).map((m) => ({ received_sponsor_id: Number(m.received_sponsor_id), mapped_sponsor_id: Number(m.mapped_sponsor_id) }))
    : [];

  // ---- tiers: raw tier → canonical tier (mapping first, then same name)
  const tierById = new Map(tiers.map((t) => [t.id, t]));
  const tierByName = new Map(tiers.map((t) => [t.tier_name.toLowerCase(), t]));
  const mappedTier = new Map<string, (typeof tiers)[number]>();
  for (const m of tierMappings) {
    const t = tierById.get(Number(m.tier_id));
    if (t && m.found_name) mappedTier.set(m.found_name.toLowerCase(), t);
  }
  const resolveTier = (raw: string | null) => {
    const key = raw?.trim().toLowerCase();
    if (!key) return null;
    return mappedTier.get(key) ?? tierByName.get(key) ?? null;
  };

  // ---- editions per year
  const yearOfEvent = new Map<number, number>();
  const editionsByYear = new Map<number, typeof events>();
  for (const e of events) {
    const y = editionYearOf(e);
    yearOfEvent.set(e.id, y);
    const list = editionsByYear.get(y);
    if (list) list.push(e);
    else editionsByYear.set(y, [e]);
  }

  // ---- identity: domains of the event itself never identify a sponsor
  const eventDomains = new Set<string>();
  for (const url of [series.website_url, ...events.map((e) => e.sponsors_portal_link)]) {
    const d = sponsorDomain(url);
    if (d) eventDomains.add(d);
  }
  const nameKey = new Map<number, string>();
  const domainOf = new Map<number, string | null>();
  // A domain used by two differently named sponsors in one edition is ambiguous
  const namesPerDomainPerEvent = new Map<string, Set<string>>();
  for (const s of sponsors) {
    const n = normalizeSponsorName(s.name);
    nameKey.set(s.id, n);
    const d = sponsorDomain(s.website_url);
    const domain = d && !eventDomains.has(d) ? d : null;
    domainOf.set(s.id, domain);
    if (domain) {
      const k = `${s.event_id}|${domain}`;
      const set = namesPerDomainPerEvent.get(k) ?? new Set<string>();
      set.add(n);
      namesPerDomainPerEvent.set(k, set);
    }
  }
  const ambiguousDomains = new Set<string>();
  for (const [k, names] of namesPerDomainPerEvent) {
    if (names.size > 1) ambiguousDomains.add(k.split("|")[1]);
  }

  const uf = new UnionFind();
  const firstByKey = new Map<string, number>();
  const link = (key: string, id: number) => {
    const first = firstByKey.get(key);
    if (first === undefined) firstByKey.set(key, id);
    else uf.union(first, id);
  };
  for (const s of sponsors) {
    link(`n:${nameKey.get(s.id)}`, s.id);
    const d = domainOf.get(s.id);
    if (d && !ambiguousDomains.has(d)) link(`d:${d}`, s.id);
  }
  for (const m of merges) uf.union(m.mapped_sponsor_id, m.received_sponsor_id);

  // ---- group sponsors into companies, best tier per year
  const groups = new Map<number, TrendSponsor & { _latestYear: number }>();
  for (const s of sponsors) {
    const root = uf.find(s.id);
    const year = yearOfEvent.get(s.event_id)!;
    const t = resolveTier(s.tier);
    const entry: SponsorYearEntry = {
      sponsor_id: s.id,
      event_id: s.event_id,
      name: s.name,
      tier: s.tier,
      canonical_tier: t?.tier_name ?? null,
      rank: t?.rank ?? null,
      value: t?.monetary_value ?? null,
    };
    let g = groups.get(root);
    if (!g) {
      g = {
        key: `s${root}`,
        name: s.name,
        logo_url: null,
        website_url: null,
        domain: null,
        years: {},
        status: {},
        _latestYear: -Infinity,
      };
      groups.set(root, g);
    }
    const prev = g.years[year];
    if (!prev || (entry.rank ?? -1) > (prev.rank ?? -1)) g.years[year] = entry;
    // Name, logo and site come from the latest edition that has them
    if (year >= g._latestYear) {
      g._latestYear = year;
      g.name = s.name;
    }
    if (s.logo_url && (year >= g._latestYear || !g.logo_url)) g.logo_url = s.logo_url;
    if (s.website_url && (year >= g._latestYear || !g.website_url)) {
      g.website_url = unwrapArchiveUrl(s.website_url);
    }
    g.domain = g.domain ?? domainOf.get(s.id) ?? null;
  }
  const companies = [...groups.values()];

  // ---- year summaries and per-year statuses
  // Dates are "YYYY-MM-DD" text, so they compare correctly as strings
  const today = formatDate(todayInEventTimezone());
  const years = [...editionsByYear.keys()].sort((a, b) => a - b);
  const sponsorCountByEvent = new Map<number, number>();
  for (const s of sponsors) sponsorCountByEvent.set(s.event_id, (sponsorCountByEvent.get(s.event_id) ?? 0) + 1);

  const summaries: YearSummary[] = [];
  let previousDataYear: number | null = null;
  const seenBefore = new Set<TrendSponsor>(); // companies seen in years before the current one

  for (const year of years) {
    const editions = editionsByYear.get(year)!;
    const present = companies.filter((c) => c.years[year]);
    const started = editions.some((e) => e.start_date <= today);

    const tierCounts: Record<string, number> = {};
    let value = 0;
    let unvalued = 0;
    for (const c of present) {
      const e = c.years[year];
      const label = e.canonical_tier ?? "Other";
      tierCounts[label] = (tierCounts[label] ?? 0) + 1;
      if (e.value != null) value += e.value;
      else unvalued += 1;
    }

    const summary: YearSummary = {
      year,
      editions: editions.map((e) => ({
        event_id: e.id,
        name: e.name,
        start_date: e.start_date,
        end_date: e.end_date,
        status: e.status,
        sponsors_portal_link: e.sponsors_portal_link,
        sponsor_count: sponsorCountByEvent.get(e.id) ?? 0,
      })),
      started,
      sponsor_count: present.length,
      estimated_value: value,
      unvalued_count: unvalued,
      tier_counts: tierCounts,
      compared_to: null,
      counts: null,
      count_delta: null,
      value_delta: null,
    };

    // A year with no sponsors yet (not scraped) is not compared, and is not a baseline
    if (present.length > 0 && previousDataYear !== null) {
      const prevYear: number = previousDataYear;
      const prevSummary = summaries.find((s) => s.year === prevYear)!;
      const counts = EMPTY_COUNTS();
      for (const c of companies) {
        const now = c.years[year];
        const before = c.years[prevYear];
        let status: TrendStatus | null = null;
        if (now && !before) status = seenBefore.has(c) ? "returning" : "new";
        else if (now && before) {
          if (now.rank != null && before.rank != null) {
            status = now.rank > before.rank ? "upgraded" : now.rank < before.rank ? "downgraded" : "retained";
          } else {
            const a = (now.canonical_tier ?? now.tier ?? "").toLowerCase();
            const b = (before.canonical_tier ?? before.tier ?? "").toLowerCase();
            status = a === b ? "retained" : "changed";
          }
        } else if (!now && before) status = started ? "lost" : "pending";
        if (status) {
          c.status[year] = status;
          counts[status] += 1;
        }
      }
      summary.compared_to = prevYear;
      summary.counts = counts;
      summary.count_delta = present.length - prevSummary.sponsor_count;
      summary.value_delta = value - prevSummary.estimated_value;
    }

    summaries.push(summary);
    if (present.length > 0) {
      previousDataYear = year;
      for (const c of present) seenBefore.add(c);
    }
  }

  const latestYear = years.at(-1);
  return {
    series,
    today,
    tiers: tiers
      .map((t) => ({ name: t.tier_name, rank: t.rank, value: t.monetary_value }))
      .sort((a, b) => (b.rank ?? -1) - (a.rank ?? -1)),
    years: summaries,
    sponsors: companies
      .map(({ _latestYear, ...c }) => c)
      .sort((a, b) => {
        // Latest year's highest tier first, then name
        const ra = latestYear != null ? (a.years[latestYear]?.rank ?? -1) : -1;
        const rb = latestYear != null ? (b.years[latestYear]?.rank ?? -1) : -1;
        return rb - ra || a.name.localeCompare(b.name);
      }),
  };
}
