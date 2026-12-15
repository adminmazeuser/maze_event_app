import { NextRequest, NextResponse } from "next/server";
import { prisma, createWithNextId, serialize, Prisma } from "@/lib/prisma";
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

interface SubscriberEventRow {
  canonical_id: number;
  event_id: number | null;
  event_user_id: number | null;
  user_id: string | null;
  event_name: string | null;
  event_location: string | null;
  event_start_date: Date | null;
  event_end_date: Date | null;
  event_sponsors_portal_link: string | null;
  event_status: string | null;
  via_alias_name: string | null;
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

    // Resolve user + effective role
    const user = await getCachedKamanUser(token);
    const roleNames: string[] = user?.roles?.map((r) => r.name) ?? [];
    const isAdmin =
      roleNames.includes("Admin") ||
      roleNames.includes("Client Administrator") ||
      roleNames.includes("Administrator");
    const effectiveRole: "admin" | "subscriber" = isAdmin
      ? "admin"
      : "subscriber";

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
      if (effectiveRole === "admin") {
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
      } else {
        /**
         * SUBSCRIBER:
         *   user_events → this user's events → sponsors on those events →
         *   resolve aliases to their canonical sponsor (sponsor_mappings) →
         *   resolve mapped tier name (mapping_tier_name + tiers)
         */
        if (!user?.id) {
          return NextResponse.json(
            { error: "Cannot determine user identity" },
            { status: 401 },
          );
        }
        const userId = String(user.id);

        const subscriberCanonicalCTE = Prisma.sql`
          WITH user_subscribed_events AS (
            SELECT ue.event_id
            FROM public.user_events ue
            WHERE ue.user_id = ${userId}
          ),
          relevant_sponsors AS (
            SELECT DISTINCT
              COALESCE(sm.mapped_sponsor_id, s.id) AS canonical_id
            FROM user_subscribed_events use2
            INNER JOIN public.sponsors s
              ON s.event_id = use2.event_id
            LEFT JOIN public.sponsor_mappings sm
              ON sm.received_sponsor_id = s.id
          )
        `;

        const [sponsorRows, countRows] = await Promise.all([
          prisma.$queryRaw<SponsorRow[]>`
            ${subscriberCanonicalCTE}
            SELECT
              s.id,
              s.event_id,
              s.name,
              s.logo_url,
              COALESCE(sp.website_url, s.website_url) AS website_url,
              COALESCE(sp.email, s."contactEmail") AS "contactEmail",
              sp.linkdin_url,
              sp.contact_number,
              s.description,
              s.created_at,
              s.updated_at,
              COALESCE(t.tier_name, s.tier) AS mapped_tier_name,
              ${mergedCount}
            FROM relevant_sponsors rs
            INNER JOIN public.sponsors s ON s.id = rs.canonical_id
            LEFT JOIN public.mapping_tier_name mtn ON s.tier = mtn.found_name
            LEFT JOIN public.tiers t ON t.id = mtn.tier_id
            LEFT JOIN (${latestProfile}) sp ON sp.sponsor_id = s.id AND sp.rn = 1
            WHERE 1=1
            ${extraWhere}
            ORDER BY s.created_at DESC, s.id DESC
            LIMIT ${limit} OFFSET ${offset}
          `,
          prisma.$queryRaw<{ total: bigint }[]>`
            ${subscriberCanonicalCTE}
            SELECT COUNT(*) AS total
            FROM relevant_sponsors rs
            INNER JOIN public.sponsors s ON s.id = rs.canonical_id
            WHERE 1=1
            ${extraWhere}
          `,
        ]);
        total = Number(countRows[0]?.total ?? 0);

        if (sponsorRows.length > 0) {
          const ids = Prisma.join(sponsorRows.map((r) => r.id));

          // Events for each canonical sponsor: via the sponsor's own event
          // OR via any alias mapped to that canonical.
          const eventRows = await prisma.$queryRaw<SubscriberEventRow[]>`
            SELECT s.id AS canonical_id,
                   e.id AS event_id,
                   ue.id AS event_user_id,
                   ue.user_id AS user_id,
                   e.name AS event_name, e.location AS event_location,
                   e.start_date AS event_start_date, e.end_date AS event_end_date,
                   e.sponsors_portal_link AS event_sponsors_portal_link,
                   e.status AS event_status,
                   NULL AS via_alias_name
            FROM public.user_events ue
            LEFT JOIN public.events e
              ON e.id = ue.event_id
            INNER JOIN public.sponsors s
              ON s.event_id = ue.event_id
            WHERE ue.user_id = ${userId}
              AND s.id IN (${ids})

            UNION ALL

            SELECT sm.mapped_sponsor_id AS canonical_id,
                   e.id AS event_id,
                   ue.id AS event_user_id,
                   ue.user_id AS user_id,
                   e.name AS event_name, e.location AS event_location,
                   e.start_date AS event_start_date, e.end_date AS event_end_date,
                   e.sponsors_portal_link AS event_sponsors_portal_link,
                   e.status AS event_status,
                   alias_s.name AS via_alias_name
            FROM public.user_events ue
            LEFT JOIN public.events e
              ON e.id = ue.event_id
            INNER JOIN public.sponsors alias_s
              ON alias_s.event_id = ue.event_id
            INNER JOIN public.sponsor_mappings sm
              ON sm.received_sponsor_id = alias_s.id
            WHERE ue.user_id = ${userId}
              AND sm.mapped_sponsor_id IN (${ids})
          `;

          const eventsByCanonical = new Map<number, EventInfo[]>();
          const seenByCanonical = new Map<number, Set<string>>();
          for (const row of eventRows) {
            const cid = row.canonical_id;
            const dedupeKey =
              row.event_user_id != null
                ? `ue:${row.event_user_id}`
                : `ev:${row.event_id ?? null}`;

            let seen = seenByCanonical.get(cid);
            if (!seen) {
              seen = new Set();
              seenByCanonical.set(cid, seen);
            }
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);

            const list = eventsByCanonical.get(cid) ?? [];
            list.push({
              event_id: row.event_id ?? null,
              event_name: row.event_name ?? null,
              event_location: row.event_location ?? null,
              event_start_date: row.event_start_date ?? null,
              event_end_date: row.event_end_date ?? null,
              event_sponsors_portal_link: row.event_sponsors_portal_link ?? null,
              event_status: row.event_status ?? null,
              user_id: row.user_id ?? null,
              via_alias_name: row.via_alias_name ?? null,
            });
            eventsByCanonical.set(cid, list);
          }

          for (const row of sponsorRows) {
            data.push(toSponsorOutput(row, eventsByCanonical.get(row.id) ?? []));
          }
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

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body.event_id || !body.name) {
      return NextResponse.json(
        { error: "event_id and name are required" },
        { status: 400 },
      );
    }

    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const now = new Date();
    const fields = {
      event_id: body.event_id,
      name: body.name,
      logo_url: body.logo_url || null,
      tier: body.tier || null,
      website_url: body.website_url || null,
      linkdinUrl: body.linkdinUrl || null,
      contactEmail: body.contactEmail || null,
      description: body.description || null,
      changed: body.changed ?? false,
    };

    const { id } = await createWithNextId(prisma.sponsors, (nextId) =>
      prisma.sponsors.create({
        data: {
          ...fields,
          id: nextId,
          event_id: Number(fields.event_id),
          created_at: now,
          updated_at: now,
        },
        select: { id: true },
      }),
    );

    // Same response shape as before: the submitted fields + id + ISO timestamps
    return NextResponse.json(
      {
        id,
        ...fields,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Error creating sponsor:", error);
    return NextResponse.json(
      { error: "Failed to create sponsor" },
      { status: 500 },
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body.id) {
      return NextResponse.json(
        { error: "Sponsor ID is required" },
        { status: 400 },
      );
    }

    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const sponsorId = Number(body.id);

    const [sponsor, existingProfile] = await Promise.all([
      prisma.sponsors.findUnique({
        where: { id: sponsorId },
        select: { name: true },
      }),
      prisma.sponsor_profile.findFirst({
        where: { sponsor_id: sponsorId },
        select: { id: true },
      }),
    ]);

    if (!sponsor) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    const profile = {
      linkedin_url: body.linkdinUrl,
      email: body.contactEmail,
      website_url: body.website_url,
      contact_number: body.contactNumber,
      description: body.description,
    };
    const now = new Date();

    // Profile exists → update
    if (existingProfile) {
      try {
        await prisma.sponsor_profile.updateMany({
          where: { sponsor_id: sponsorId },
          data: { ...profile, updated_at: now },
        });
      } catch (error) {
        console.error("Error updating sponsor profile:", error);
        return NextResponse.json(
          { error: "Failed to update sponsor profile" },
          { status: 500 },
        );
      }

      return NextResponse.json({
        message: "Sponsor profile updated successfully",
        action: "updated",
      });
    }

    // No profile yet → insert
    try {
      await createWithNextId(prisma.sponsor_profile, (id) =>
        prisma.sponsor_profile.create({
          data: {
            ...profile,
            id,
            sponsor_id: sponsorId,
            sponsor_name: sponsor.name ?? "Unknown Sponsor",
            created_at: now,
            updated_at: now,
          },
          select: { id: true },
        }),
      );
    } catch (error) {
      console.error("Error inserting sponsor profile:", error);
      return NextResponse.json(
        { error: "Failed to insert sponsor profile" },
        { status: 500 },
      );
    }

    return NextResponse.json({
      message: "Sponsor profile created successfully",
      action: "inserted",
    });
  } catch (error) {
    console.error("Error updating sponsor profile:", error);
    return NextResponse.json(
      { error: "Failed to update sponsor profile" },
      { status: 500 },
    );
  }
}

// PATCH: Toggle auto_refresh for a sponsor by ID
export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, auto_refresh } = body;

    if (!id) {
      return NextResponse.json(
        { error: "Sponsor ID is required" },
        { status: 400 },
      );
    }

    if (typeof auto_refresh !== "boolean") {
      return NextResponse.json(
        { error: "auto_refresh must be a boolean (true or false)" },
        { status: 400 },
      );
    }

    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    // updateMany returns a count instead of throwing when the id is missing
    let count: number;
    try {
      ({ count } = await prisma.sponsors.updateMany({
        where: { id: Number(id) },
        data: { auto_refresh, updated_at: new Date() },
      }));
    } catch (error) {
      console.error("Error updating sponsor auto_refresh:", error);
      return NextResponse.json(
        { error: "Failed to update sponsor auto_refresh" },
        { status: 500 },
      );
    }

    if (count === 0) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    return NextResponse.json({
      message: `Auto-refresh ${auto_refresh ? "enabled" : "disabled"} successfully`,
      id,
      auto_refresh,
    });
  } catch (error) {
    console.error("Error toggling auto_refresh:", error);
    return NextResponse.json(
      { error: "Failed to toggle auto_refresh" },
      { status: 500 },
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "Sponsor ID is required" },
        { status: 400 },
      );
    }

    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    // deleteMany returns a count instead of throwing when the id is missing
    const { count } = await prisma.sponsors.deleteMany({
      where: { id: Number(id) },
    });

    if (count === 0) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    return NextResponse.json({ message: "Sponsor deleted successfully" });
  } catch (error) {
    console.error("Error deleting sponsor:", error);
    return NextResponse.json(
      { error: "Failed to delete sponsor" },
      { status: 500 },
    );
  }
}
