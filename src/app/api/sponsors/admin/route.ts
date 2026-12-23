import { NextRequest, NextResponse } from "next/server";
import { Sql, empty, join, query, sql } from "@/lib/kdlDb";
import { getToken, getCachedKamanUser } from "@/lib/auth";

interface EventInfo {
  event_id: string | number | null;
  event_name: string | null;
  event_location: string | null;
  event_start_date: string | null;
  event_end_date: string | null;
  event_sponsors_portal_link: string | null;
  event_status: string | null;
  event_user_id?: number | null;
  user_id?: string | null;
  via_alias_name?: string | null;
}

interface SponsorOutput {
  id: number;
  event_id: number;
  name: string;
  logo_url: string | null;
  website_url: string | null;
  contactEmail: string | null;
  linkdinUrl: string | null;
  contact_number: string | null;
  description: string | null;
  tier: string | null;
  merged_count: number;
  changed: boolean;
  created_at: string | null;
  updated_at: string | null;
  events: EventInfo[];
}

interface SponsorRow {
  id: number;
  event_id: number;
  name: string | null;
  logo_url: string | null;
  website_url: string | null;
  contactEmail: string | null;
  linkdin_url: string | null;
  contact_number: string | null;
  description: string | null;
  changed?: boolean | null;
  created_at: string | null;
  updated_at: string | null;
  mapped_tier_name: string | null;
  merged_count: bigint | number | null;
}

interface AliasRow {
  root_id: number;
  alias_id: number;
  alias_name: string | null;
  alias_event_id: number | null;
}

// How many levels of sponsor_mappings (alias of an alias of …) the admin view follows
const MAX_ALIAS_DEPTH = 10;

/**
 * Every sponsor that maps into one of `rootIds`, directly or transitively
 * (up to MAX_ALIAS_DEPTH levels; roots themselves are never aliases). A
 * sponsor reachable from more than one root is kept once, at its shallowest
 * depth. Sorted by depth, then alias id. The lake has no recursive SQL, so
 * the mapping tree is walked here, breadth first.
 */
async function findAliases(rootIds: number[]): Promise<AliasRow[]> {
  const mappings = await query<{ received_sponsor_id: number; mapped_sponsor_id: number }>(
    sql`SELECT received_sponsor_id, mapped_sponsor_id FROM sponsor_mappings`,
  );
  if (mappings.length === 0) return [];

  const childrenOf = new Map<number, number[]>();
  for (const m of mappings) {
    const list = childrenOf.get(m.mapped_sponsor_id) ?? [];
    list.push(m.received_sponsor_id);
    childrenOf.set(m.mapped_sponsor_id, list);
  }

  const roots = new Set(rootIds);
  // alias id → where it was first reached (shallowest depth wins)
  const best = new Map<number, { root_id: number; depth: number }>();
  for (const rootId of rootIds) {
    const seen = new Set<number>([rootId]);
    let level = [rootId];
    for (let depth = 1; depth <= MAX_ALIAS_DEPTH && level.length > 0; depth++) {
      const next: number[] = [];
      for (const parent of level) {
        for (const child of childrenOf.get(parent) ?? []) {
          if (seen.has(child) || roots.has(child)) continue;
          seen.add(child);
          next.push(child);
          const current = best.get(child);
          if (!current || depth < current.depth) best.set(child, { root_id: rootId, depth });
        }
      }
      level = next;
    }
  }
  if (best.size === 0) return [];

  // Aliases must still exist as sponsors (as the old INNER JOIN required)
  const aliasSponsors = await query<{ id: number; name: string | null; event_id: number | null }>(
    sql`SELECT id, name, event_id FROM sponsors WHERE id IN (${[...best.keys()]})`,
  );
  const sponsorById = new Map(aliasSponsors.map((s) => [s.id, s]));

  return [...best.entries()]
    .filter(([aliasId]) => sponsorById.has(aliasId))
    .sort(([a, x], [b, y]) => x.depth - y.depth || a - b)
    .map(([aliasId, { root_id }]) => {
      const alias = sponsorById.get(aliasId)!;
      return {
        root_id,
        alias_id: aliasId,
        alias_name: alias.name ?? null,
        alias_event_id: alias.event_id ?? null,
      };
    });
}

function toSponsorOutput(row: SponsorRow, events: EventInfo[]): SponsorOutput {
  return {
    id: row.id,
    event_id: row.event_id,
    name: row.name ?? "",
    logo_url: row.logo_url ?? null,
    website_url: row.website_url ?? null,
    contactEmail: row.contactEmail ?? null,
    linkdinUrl: row.linkdin_url ?? null,
    contact_number: row.contact_number ?? null,
    description: row.description ?? null,
    tier: row.mapped_tier_name ?? null,
    merged_count: Number(row.merged_count ?? 0),
    changed: row.changed ?? false,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
    events,
  };
}

/**
 * GET /api/sponsors/admin: the admin sponsors list (canonical sponsors
 * with every event they appear in, through merged aliases).
 * Filters (unchanged): page, limit, event_id, tier, changed, name, names
 * Admins only. Create / edit / delete stay on /api/sponsors.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "100", 10);
    const offset = (page - 1) * limit;
    const eventId = searchParams.get("event_id");
    const tier = searchParams.get("tier");
    const changed = searchParams.get("changed");
    const name = searchParams.get("name");
    const names = searchParams.get("names");

    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    // Admins only
    const user = await getCachedKamanUser(token);
    const roleNames: string[] = user?.roles?.map((r) => r.name) ?? [];
    const isAdmin =
      roleNames.includes("Admin") ||
      roleNames.includes("Client Administrator") ||
      roleNames.includes("Administrator");
    if (!isAdmin) {
      return NextResponse.json({ error: "Admins only" }, { status: 403 });
    }
    const effectiveRole = "admin" as const;

    // Extra filters, applied to the canonical sponsor's own fields
    if (!(limit >= 0) || !(offset >= 0) || (eventId && !Number.isInteger(Number(eventId)))) {
      return NextResponse.json({ error: "Failed to query sponsors" }, { status: 500 });
    }

    const filters: Sql[] = [];
    if (eventId) filters.push(sql`s.event_id = ${Number(eventId)}`);
    if (tier) filters.push(sql`s.tier = ${tier}`);
    if (changed === "true") filters.push(sql`s.changed = true`);
    if (changed === "false") filters.push(sql`s.changed = false`);
    if (name && name.trim()) {
      filters.push(sql`LOWER(s.name) LIKE LOWER(${`%${name.trim()}%`})`);
    }
    if (names && names.trim()) {
      const nameList = names
        .split(",")
        .map((n) => n.trim())
        .filter(Boolean)
        .map((n) => n.toLowerCase());
      if (nameList.length > 0) {
        filters.push(sql`LOWER(s.name) IN (${nameList})`);
      }
    }
    const extraWhere = filters.length > 0 ? sql`AND ${join(filters, " AND ")}` : empty;

    const data: SponsorOutput[] = [];
    let total = 0;

    // Latest sponsor_profile row per sponsor
    const latestProfile = sql`
      SELECT sponsor_id, linkedin_url AS linkdin_url, email, website_url, contact_number, description,
             ROW_NUMBER() OVER (
               PARTITION BY sponsor_id
               ORDER BY updated_at DESC, id DESC
             ) AS rn
      FROM sponsor_profile
    `;

    const mergedCount = sql`
      COALESCE((
        SELECT COUNT(*) FROM sponsor_mappings sm
        WHERE sm.mapped_sponsor_id = s.id
      ), 0) AS merged_count
    `;

    try {
      // Canonical sponsors only: exclude any sponsor that is someone else's alias
      const isCanonical = sql`NOT EXISTS (
        SELECT 1 FROM sponsor_mappings sm
        WHERE sm.received_sponsor_id = s.id
      )`;

      const [sponsorRows, countRows] = await Promise.all([
        query<SponsorRow>(sql`
          SELECT
            s.id,
            s.event_id,
            s.name,
            s.logo_url,
            sp.website_url AS website_url,
            sp.email AS "contactEmail",
            sp.linkdin_url,
            sp.contact_number,
            s.changed,
            sp.description,
            s.created_at,
            s.updated_at,
            COALESCE(t.tier_name, s.tier) AS mapped_tier_name,
            ${mergedCount}
          FROM sponsors s
          LEFT JOIN mapping_tier_name mtn ON s.tier = mtn.found_name
          LEFT JOIN tiers t ON t.id = mtn.tier_id
          LEFT JOIN (${latestProfile}) sp ON sp.sponsor_id = s.id AND sp.rn = 1
          WHERE ${isCanonical}
          ${extraWhere}
          ORDER BY s.created_at DESC, s.id DESC
          LIMIT ${limit} OFFSET ${offset}
        `),
        query<{ total: number }>(sql`
          SELECT COUNT(*) AS total
          FROM sponsors s
          WHERE ${isCanonical}
          ${extraWhere}
        `),
      ]);
      total = Number(countRows[0]?.total ?? 0);

      if (sponsorRows.length > 0) {
        const aliasRows = await findAliases(sponsorRows.map((r) => r.id));

        const aliasesByCanonical = new Map<number, AliasRow[]>();
        for (const alias of aliasRows) {
          const list = aliasesByCanonical.get(alias.root_id) ?? [];
          list.push(alias);
          aliasesByCanonical.set(alias.root_id, list);
        }

        // Every event we need: each canonical's own + each alias's
        const eventIdSet = new Set<number>();
        for (const r of sponsorRows) {
          if (Number.isFinite(r.event_id)) eventIdSet.add(r.event_id);
        }
        for (const a of aliasRows) {
          if (a.alias_event_id != null) eventIdSet.add(a.alias_event_id);
        }

        const events =
          eventIdSet.size > 0
            ? await query<{
                id: number;
                name: string;
                location: string | null;
                start_date: string;
                end_date: string;
                sponsors_portal_link: string | null;
                status: string;
              }>(sql`
                SELECT id, name, location, start_date, end_date, sponsors_portal_link, status
                FROM events
                WHERE id IN (${Array.from(eventIdSet)})
              `)
            : [];
        const eventsById = new Map(events.map((e) => [e.id, e]));

        // Always carries the event_id forward even if the events row is missing
        const toEventInfo = (
          id: number | null,
          via_alias_name: string | null,
        ): EventInfo => {
          const ev = id != null ? eventsById.get(id) : undefined;
          return {
            event_id: id,
            event_name: ev?.name ?? null,
            event_location: ev?.location ?? null,
            event_start_date: ev?.start_date ?? null,
            event_end_date: ev?.end_date ?? null,
            event_sponsors_portal_link: ev?.sponsors_portal_link ?? null,
            event_status: ev?.status ?? null,
            via_alias_name,
          };
        };

        for (const row of sponsorRows) {
          const sponsorEvents: EventInfo[] = [
            toEventInfo(Number.isFinite(row.event_id) ? row.event_id : null, null),
          ];
          for (const alias of aliasesByCanonical.get(row.id) ?? []) {
            sponsorEvents.push(
              toEventInfo(alias.alias_event_id ?? null, alias.alias_name ?? null),
            );
          }
          data.push(toSponsorOutput(row, sponsorEvents));
        }
      }
    } catch (queryError: unknown) {
      const err = queryError as { message?: string };
      console.error("Sponsors query failed:", err?.message);
      console.error("Full query error:", queryError);
      return NextResponse.json(
        { error: "Failed to query sponsors" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      data,
      pagination: { page, limit, total },
      meta: { effectiveRole, userId: user?.id },
    });
  } catch (error: unknown) {
    console.error("Error retrieving sponsors:", error);
    const err = error as { status?: number };
    if (err.status === 401) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }
    return NextResponse.json(
      { error: "Failed to retrieve sponsors" },
      { status: 500 },
    );
  }
}
