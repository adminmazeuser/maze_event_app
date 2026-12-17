import { NextRequest, NextResponse } from "next/server";
import { prisma, serialize, Prisma } from "@/lib/prisma";
import { getToken, getCachedKamanUser } from "@/lib/auth";

interface EventInfo {
  event_id: string | number | null;
  event_name: string | null;
  event_location: string | null;
  event_start_date: Date | null;
  event_end_date: Date | null;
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
  created_at: Date | null;
  updated_at: Date | null;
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
  created_at: Date | null;
  updated_at: Date | null;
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
    const filters: Prisma.Sql[] = [];
    if (eventId) filters.push(Prisma.sql`s.event_id = ${eventId}::int`);
    if (tier) filters.push(Prisma.sql`s.tier = ${tier}`);
    if (changed === "true") filters.push(Prisma.sql`s.changed = true`);
    if (changed === "false") filters.push(Prisma.sql`s.changed = false`);
    if (name && name.trim()) {
      filters.push(Prisma.sql`LOWER(s.name) LIKE LOWER(${`%${name.trim()}%`})`);
    }
    if (names && names.trim()) {
      const nameList = names
        .split(",")
        .map((n) => n.trim())
        .filter(Boolean)
        .map((n) => n.toLowerCase());
      if (nameList.length > 0) {
        filters.push(Prisma.sql`LOWER(s.name) IN (${Prisma.join(nameList)})`);
      }
    }
    const extraWhere =
      filters.length > 0
        ? Prisma.sql`AND ${Prisma.join(filters, " AND ")}`
        : Prisma.empty;

    const data: SponsorOutput[] = [];
    let total = 0;

    // Latest sponsor_profile row per sponsor
    const latestProfile = Prisma.sql`
      SELECT sponsor_id, linkedin_url AS linkdin_url, email, website_url, contact_number, description,
             ROW_NUMBER() OVER (
               PARTITION BY sponsor_id
               ORDER BY updated_at DESC, id DESC
             ) AS rn
      FROM public.sponsor_profile
    `;

    const mergedCount = Prisma.sql`
      COALESCE((
        SELECT COUNT(*) FROM public.sponsor_mappings sm
        WHERE sm.mapped_sponsor_id = s.id
      ), 0) AS merged_count
    `;

    try {
      // Canonical sponsors only: exclude any sponsor that is someone else's alias
      const isCanonical = Prisma.sql`NOT EXISTS (
        SELECT 1 FROM public.sponsor_mappings sm
        WHERE sm.received_sponsor_id = s.id
      )`;

      const [sponsorRows, countRows] = await Promise.all([
        prisma.$queryRaw<SponsorRow[]>`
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
          FROM public.sponsors s
          LEFT JOIN public.mapping_tier_name mtn ON s.tier = mtn.found_name
          LEFT JOIN public.tiers t ON t.id = mtn.tier_id
          LEFT JOIN (${latestProfile}) sp ON sp.sponsor_id = s.id AND sp.rn = 1
          WHERE ${isCanonical}
          ${extraWhere}
          ORDER BY s.created_at DESC, s.id DESC
          LIMIT ${limit} OFFSET ${offset}
        `,
        prisma.$queryRaw<{ total: bigint }[]>`
          SELECT COUNT(*) AS total
          FROM public.sponsors s
          WHERE ${isCanonical}
          ${extraWhere}
        `,
      ]);
      total = Number(countRows[0]?.total ?? 0);

      if (sponsorRows.length > 0) {
        /**
         * Walk down the mapping tree from every canonical sponsor on this
         * page in one recursive query: every sponsor that maps into it,
         * directly or transitively (up to MAX_ALIAS_DEPTH levels, cycles
         * cut by the path check). A sponsor reachable from more than one
         * place is kept once, at its shallowest depth (= BFS first visit).
         */
        const rootIds = sponsorRows.map((r) => r.id);
        const aliasRows = await prisma.$queryRaw<AliasRow[]>`
          WITH RECURSIVE tree AS (
            SELECT sm.mapped_sponsor_id AS root_id,
                   sm.received_sponsor_id AS alias_id,
                   ms.name AS alias_name,
                   ms.event_id AS alias_event_id,
                   1 AS depth,
                   ARRAY[sm.mapped_sponsor_id, sm.received_sponsor_id] AS path
            FROM public.sponsor_mappings sm
            INNER JOIN public.sponsors ms ON ms.id = sm.received_sponsor_id
            WHERE sm.mapped_sponsor_id IN (${Prisma.join(rootIds)})
              AND sm.received_sponsor_id NOT IN (${Prisma.join(rootIds)})
            UNION ALL
            SELECT t.root_id,
                   sm.received_sponsor_id,
                   ms.name,
                   ms.event_id,
                   t.depth + 1,
                   t.path || sm.received_sponsor_id
            FROM tree t
            INNER JOIN public.sponsor_mappings sm ON sm.mapped_sponsor_id = t.alias_id
            INNER JOIN public.sponsors ms ON ms.id = sm.received_sponsor_id
            WHERE t.depth < ${MAX_ALIAS_DEPTH}
              AND sm.received_sponsor_id <> ALL (t.path)
              AND sm.received_sponsor_id NOT IN (${Prisma.join(rootIds)})
          ),
          first_visit AS (
            SELECT DISTINCT ON (alias_id) root_id, alias_id, alias_name, alias_event_id, depth
            FROM tree
            ORDER BY alias_id, depth
          )
          SELECT root_id, alias_id, alias_name, alias_event_id
          FROM first_visit
          ORDER BY depth, alias_id
        `;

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
            ? await prisma.events.findMany({
                where: { id: { in: Array.from(eventIdSet) } },
                select: {
                  id: true,
                  name: true,
                  location: true,
                  start_date: true,
                  end_date: true,
                  sponsors_portal_link: true,
                  status: true,
                },
              })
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
      data: serialize(data),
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
