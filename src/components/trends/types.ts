// Shapes returned by /api/series and /api/series/:id (see lib/sponsorTrends.ts)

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
  tier: string | null;
  canonical_tier: string | null;
  rank: number | null;
  value: number | null;
}

export interface TrendSponsor {
  key: string;
  name: string;
  logo_url: string | null;
  website_url: string | null;
  domain: string | null;
  years: Record<string, SponsorYearEntry>;
  status: Record<string, TrendStatus>;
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
  started: boolean;
  sponsor_count: number;
  estimated_value: number;
  unvalued_count: number;
  tier_counts: Record<string, number>;
  compared_to: number | null;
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

export interface SeriesEditionRow {
  id: number;
  name: string;
  start_date: string;
  end_date: string;
  status: string;
  series_id: number | null;
  year: number;
  sponsors_portal_link: string | null;
  sponsor_count: number;
}

export interface SeriesListItem {
  id: number;
  name: string;
  website_url: string | null;
  description: string | null;
  editions: SeriesEditionRow[];
}

export interface SeriesListResponse {
  data: SeriesListItem[];
  unassigned: SeriesEditionRow[];
}
