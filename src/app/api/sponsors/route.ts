import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import {
  createTable,
  getLastInsertedRow,
  insertIntoKDL,
  updateInKDL,
  deleteFromKDL,
  tableExists,
  TABLES,
} from "@/lib/kdl";
import { getToken, getCachedKamanUser, dlog } from "@/lib/auth";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

interface EventInfo {
  event_id: string | number | null;
  event_name: string | null;
  event_location: string | null;
  event_start_date: string | null;
  event_end_date: string | null;
  event_sponsors_portal_link: string | null;
  event_status: string | null;
  event_user_id?: number | null;
  user_id?: number | null;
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

type RawSponsorRow = Record<string, unknown>;

export async function GET(request: NextRequest) {
  try {
    console.log("================ GET SPONSORS API ================");

    /**
     * ============================================================
     * STEP 1: QUERY PARAMS
     * ============================================================
     */
    dlog("STEP 1: Parsing query params");
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get("page") || "1", 10);
    const limit = parseInt(searchParams.get("limit") || "100", 10);
    const offset = (page - 1) * limit;
    const eventId = searchParams.get("event_id");
    const tier = searchParams.get("tier");
    const changed = searchParams.get("changed");
    const name = searchParams.get("name");
    const names = searchParams.get("names");
    dlog({ page, limit, offset, eventId, tier, changed, name, names });

    /**
     * ============================================================
     * STEP 2: AUTH
     * ============================================================
     */
    dlog("\nSTEP 2: Getting auth token");
    const token = await getToken();
    if (!token) {
      dlog("No token found");
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    /**
     * ============================================================
     * STEP 3: RESOLVE USER + EFFECTIVE ROLE
     * ============================================================
     */
    dlog("\nSTEP 3: Resolving user");
    const cached = await getCachedKamanUser(token);
    const user = cached
      ? {
          id: cached.id,
          email: cached.email,
          name: cached.name || "",
          username: cached.username || "",
          roles: cached.roles,
          clientId: cached.clientId,
          organizationId: cached.organizationId,
        }
      : undefined;
    dlog("user:", user);

    const roleNames: string[] =
      user?.roles?.map((r: { name: string }) => r.name) ?? [];
    const isAdmin =
      roleNames.includes("Admin") ||
      roleNames.includes("Client Administrator") ||
      roleNames.includes("Administrator");
    const effectiveRole: "admin" | "subscriber" = isAdmin
      ? "admin"
      : "subscriber";
    dlog({ userId: user?.id, roleNames, effectiveRole });

    /**
     * ============================================================
     * STEP 4: BUILD EXTRA FILTERS
     * Applied to the canonical sponsor's own fields inside the CTE.
     * ============================================================
     */
    dlog("\nSTEP 4: Building filters");
    const cteFilters: string[] = [];
    if (eventId) cteFilters.push(`s.event_id = ${eventId}`);
    if (tier) cteFilters.push(`s.tier = '${tier.replace(/'/g, "''")}'`);
    if (changed === "true") cteFilters.push(`s.changed = true`);
    if (changed === "false") cteFilters.push(`s.changed = false`);
    if (name && name.trim()) {
      const safeName = name.trim().replace(/'/g, "''");
      cteFilters.push(`LOWER(s.name) LIKE LOWER('%${safeName}%')`);
    }
    if (names && names.trim()) {
      const nameList = names
        .split(",")
        .map((n) => n.trim())
        .filter(Boolean)
        .map((n) => `'${n.replace(/'/g, "''").toLowerCase()}'`);
      if (nameList.length > 0) {
        cteFilters.push(`LOWER(s.name) IN (${nameList.join(",")})`);
      }
    }
    const cteExtraWhere =
      cteFilters.length > 0 ? `AND ${cteFilters.join(" AND ")}` : "";
    dlog("cteExtraWhere:", cteExtraWhere);

    const kaman = getKamanClient(token);
    const data: SponsorOutput[] = [];
    let total = 0;

    // Canonical-sponsor filter: exclude any sponsor that is someone else's alias
    const isCanonical = `NOT EXISTS (
      SELECT 1 FROM "main"."sponsor_mappings" sm
      WHERE sm.received_sponsor_id = s.id
    )`;

    try {
      if (effectiveRole === "admin") {
        dlog(
          "===========================sponser admin=========================",
        );
        /**
         * ============================================================
         * STEP 5A: ADMIN — two plain queries, grouped in JS
         *
         * Query A: paginated canonical sponsors (one row per sponsor)
         * Query B: flat (canonical_id, event) rows via UNION ALL —
         *   first half = canonical's own event,
         *   second half = events of every alias mapped to that canonical.
         * JS groups Query B rows by canonical_id and attaches them.
         * ============================================================
         */
        dlog("\nSTEP 5A: ADMIN FLOW");

        const sponsorSQL = `
          SELECT
            s.id,
            s.event_id,
            s.name,
            s.logo_url,
            COALESCE(sp.website_url, s.website_url) AS website_url,
            sp.email AS "contactEmail",
            sp.linkdin_url AS linkdin_url,
            sp.contact_number AS contact_number,
            s.changed,
            sp.description,
            s.created_at,
            s.updated_at,
            COALESCE(t.tier_name, s.tier) AS mapped_tier_name,
            COALESCE((
              SELECT COUNT(*) FROM "main"."sponsor_mappings" sm
              WHERE sm.mapped_sponsor_id = s.id
            ), 0) AS merged_count
          FROM "main"."sponsors" s
          LEFT JOIN "main"."mapping_tier_name" mtn ON s.tier = mtn.found_name
          LEFT JOIN "main"."tiers" t ON t.id = mtn.tier_id
          LEFT JOIN (
            SELECT sponsor_id, linkdin_url, email, website_url, contact_number,description,sponsor_name,
                   ROW_NUMBER() OVER (
                     PARTITION BY sponsor_id
                     ORDER BY updated_at DESC, id DESC
                   ) AS rn
            FROM "main"."sponsor_profile"
          ) sp ON sp.sponsor_id = s.id AND sp.rn = 1
          WHERE ${isCanonical}
          ${cteExtraWhere}
          ORDER BY s.created_at DESC, s.id DESC
          LIMIT ${limit} OFFSET ${offset}
        `;

        const countSQL = `
          SELECT COUNT(*) AS total
          FROM "main"."sponsors" s
          WHERE ${isCanonical}
          ${cteExtraWhere}
        `;

        dlog("Admin sponsor SQL:", sponsorSQL);

        const [sponsorResult, countResult] = await Promise.all([
          kaman.kdl.executeSQL(sponsorSQL, KDL_LAKEHOUSE),
          kaman.kdl.executeSQL(countSQL, KDL_LAKEHOUSE),
        ]);

        const sponsorRows = (sponsorResult.data ||
          []) as unknown as RawSponsorRow[];
        total = Number(
          ((countResult.data?.[0] ?? {}) as unknown as Record<string, unknown>)
            .total ?? 0,
        );
        dlog("Admin sponsor rows:", sponsorRows.length, "total:", total);

        if (sponsorRows.length > 0) {
          /**
           * STEP 5A.2: BFS walk down the mapping tree.
           *
           * Starting from each root canonical sponsor on this page,
           * iteratively find every sponsor that maps into it
           * (directly or transitively). Each descendant remembers
           * which root canonical it belongs to so we can group later.
           *
           * Loop is bounded by MAX_DEPTH to defend against cycles.
           */
          interface AliasRow {
            root_canonical_id: number;
            alias_id: number;
            alias_name: string | null;
            alias_event_id: number | null;
          }
          const MAX_DEPTH = 10;
          const aliasesByCanonical = new Map<number, AliasRow[]>();
          const visited = new Set<number>(sponsorRows.map((r) => Number(r.id)));
          let frontier: Map<number, number> = new Map(); // alias_id → root_canonical_id
          for (const r of sponsorRows) {
            const rid = Number(r.id);
            // Seed: each root canonical "owns" itself as a key in the frontier
            frontier.set(rid, rid);
          }

          for (let depth = 0; depth < MAX_DEPTH && frontier.size > 0; depth++) {
            const frontierIds = Array.from(frontier.keys()).join(",");
            const bfsSQL = `
              SELECT sm.mapped_sponsor_id  AS parent_id,
                     sm.received_sponsor_id AS alias_id,
                     ms.name               AS alias_name,
                     ms.event_id           AS alias_event_id
              FROM "main"."sponsor_mappings" sm
              INNER JOIN "main"."sponsors" ms ON ms.id = sm.received_sponsor_id
              WHERE sm.mapped_sponsor_id IN (${frontierIds})
            `;
            dlog(`Admin BFS depth=${depth} SQL:`, bfsSQL);
            const bfsResult = await kaman.kdl.executeSQL(bfsSQL, KDL_LAKEHOUSE);
            const bfsRows = (bfsResult.data ||
              []) as unknown as RawSponsorRow[];

            const nextFrontier: Map<number, number> = new Map();
            for (const row of bfsRows) {
              const parentId = Number(row.parent_id);
              const aliasId = Number(row.alias_id);
              if (!Number.isFinite(parentId) || !Number.isFinite(aliasId))
                continue;
              if (visited.has(aliasId)) continue; // cycle / already-seen guard
              visited.add(aliasId);

              // Inherit the root from the parent
              const rootId = frontier.get(parentId) ?? parentId;

              const aliasEventIdRaw = Number(row.alias_event_id);
              const aliasEntry: AliasRow = {
                root_canonical_id: rootId,
                alias_id: aliasId,
                alias_name: (row.alias_name as string) ?? null,
                alias_event_id: Number.isFinite(aliasEventIdRaw)
                  ? aliasEventIdRaw
                  : null,
              };
              if (!aliasesByCanonical.has(rootId))
                aliasesByCanonical.set(rootId, []);
              aliasesByCanonical.get(rootId)!.push(aliasEntry);

              // This alias becomes a parent for the next BFS level
              nextFrontier.set(aliasId, rootId);
            }

            if (depth === MAX_DEPTH - 1 && nextFrontier.size > 0) {
              console.warn(
                `[Sponsors GET] BFS hit MAX_DEPTH=${MAX_DEPTH}; remaining frontier=${nextFrontier.size}`,
              );
            }
            frontier = nextFrontier;
          }

          /**
           * STEP 5A.3: collect every event_id we need details for —
           * the canonical sponsor's own event_id, plus every descendant's.
           */
          const eventIdSet = new Set<number>();
          for (const r of sponsorRows) {
            const eid = Number(r.event_id);
            if (Number.isFinite(eid)) eventIdSet.add(eid);
          }
          for (const aliases of aliasesByCanonical.values()) {
            for (const a of aliases) {
              if (a.alias_event_id != null) eventIdSet.add(a.alias_event_id);
            }
          }

          /**
           * STEP 5A.4: one flat SELECT against events for every needed id.
           * No JOINs — avoids the LEFT-JOIN miss we were seeing.
           */
          const eventsById = new Map<number, RawSponsorRow>();
          if (eventIdSet.size > 0) {
            const eventIdsCsv = Array.from(eventIdSet).join(",");
            const eventsSQL = `
              SELECT id, name, location, start_date, end_date,
                     sponsors_portal_link, status
              FROM "main"."events"
              WHERE id IN (${eventIdsCsv})
            `;
            dlog("Admin events SQL:", eventsSQL);
            const eventsResult = await kaman.kdl.executeSQL(
              eventsSQL,
              KDL_LAKEHOUSE,
            );
            for (const row of (eventsResult.data ||
              []) as unknown as RawSponsorRow[]) {
              const id = Number(row.id);
              if (Number.isFinite(id)) eventsById.set(id, row);
            }
          }

          /**
           * Helper — turn an event row + the sponsor.event_id into an EventInfo.
           * Always carries the event_id forward even if the events row is missing.
           */
          const toEventInfo = (
            eventId: number | null,
            via_alias_name: string | null,
          ): EventInfo => {
            const ev = eventId != null ? eventsById.get(eventId) : undefined;
            return {
              event_id: eventId,
              event_name: (ev?.name as string) ?? null,
              event_location: (ev?.location as string) ?? null,
              event_start_date: (ev?.start_date as string) ?? null,
              event_end_date: (ev?.end_date as string) ?? null,
              event_sponsors_portal_link:
                (ev?.sponsors_portal_link as string) ?? null,
              event_status: (ev?.status as string) ?? null,
              via_alias_name,
            };
          };

          for (const row of sponsorRows) {
            const canonicalId = row.id as number;
            const ownEventId = Number(row.event_id);
            const events: EventInfo[] = [];

            // Sponsor's own event
            events.push(
              toEventInfo(
                Number.isFinite(ownEventId) ? ownEventId : null,
                null,
              ),
            );

            // Each alias contributes its own event + the alias sponsor name
            for (const alias of aliasesByCanonical.get(canonicalId) ?? []) {
              const aliasEventId = Number(alias.alias_event_id);
              events.push(
                toEventInfo(
                  Number.isFinite(aliasEventId) ? aliasEventId : null,
                  (alias.alias_name as string) ?? null,
                ),
              );
            }

            data.push({
              id: canonicalId,
              event_id: row.event_id as number,
              name: (row.name as string) ?? "",
              logo_url: (row.logo_url as string) ?? null,
              website_url: (row.website_url as string) ?? null,
              contactEmail: (row.contactEmail as string) ?? null,
              linkdinUrl: (row.linkdin_url as string) ?? null,
              contact_number: (row.contact_number as string) ?? null,
              description: (row.description as string) ?? null,
              tier: (row.mapped_tier_name as string) ?? null,
              merged_count: Number(row.merged_count ?? 0),
              changed: (row.changed as boolean) ?? false,
              created_at: (row.created_at as string) ?? null,
              updated_at: (row.updated_at as string) ?? null,
              events,
            });
          }
        }
      } else {
        dlog("==================else Block======================", user);

        /**
         * ============================================================
         * STEP 5B: SUBSCRIBER — flow:
         *   1. user_events  →  filter rows for this user
         *   2. events       →  join event details by events.id
         *   3. sponsors     →  pull every sponsor on those events
         *   4. sponsor_mappings → if a sponsor is a received alias,
         *                         resolve it to its canonical mapped_sponsor_id
         *   5. mapping_tier_name + tiers → resolve mapped tier name
         * ============================================================
         */
        dlog("\nSTEP 5B: SUBSCRIBER FLOW");

        if (!user?.id) {
          dlog("Missing userId");
          return NextResponse.json(
            { error: "Cannot determine user identity" },
            { status: 401 },
          );
        }

        // CTE that produces (canonical_id) for every sponsor reachable
        // from this user's user_events rows. A sponsor that is a
        // received alias is resolved to its mapped_sponsor_id.
        const subscriberCanonicalCTE = `
          WITH user_subscribed_events AS (
            SELECT ue.event_id
            FROM "main"."user_events" ue
            WHERE ue.user_id = ${user.id}
          ),
          relevant_sponsors AS (
            SELECT DISTINCT
              COALESCE(sm.mapped_sponsor_id, s.id) AS canonical_id
            FROM user_subscribed_events use2
            INNER JOIN "main"."sponsors" s
              ON s.event_id = use2.event_id
            LEFT JOIN "main"."sponsor_mappings" sm
              ON sm.received_sponsor_id = s.id
          )
        `;
        dlog(
          "=======================subscriberCanonicalCTE====================",
          subscriberCanonicalCTE,
        );

        const sponsorSQL = `
          ${subscriberCanonicalCTE}
          SELECT
            s.id,
            s.event_id,
            s.name,
            s.logo_url,
            COALESCE(sp.website_url, s.website_url) AS website_url,
            COALESCE(sp.email, s."contactEmail") AS "contactEmail",
            sp.linkdin_url AS linkdin_url,
            sp.contact_number AS contact_number,
            s.description,
            s.created_at,
            s.updated_at,
            COALESCE(t.tier_name, s.tier) AS mapped_tier_name,
            COALESCE((
              SELECT COUNT(*) FROM "main"."sponsor_mappings" sm
              WHERE sm.mapped_sponsor_id = s.id
            ), 0) AS merged_count
          FROM relevant_sponsors rs
          INNER JOIN "main"."sponsors" s ON s.id = rs.canonical_id
          LEFT JOIN "main"."mapping_tier_name" mtn ON s.tier = mtn.found_name
          LEFT JOIN "main"."tiers" t ON t.id = mtn.tier_id
          LEFT JOIN (
            SELECT sponsor_id, linkdin_url, email, website_url, contact_number,
                   ROW_NUMBER() OVER (
                     PARTITION BY sponsor_id
                     ORDER BY updated_at DESC, id DESC
                   ) AS rn
            FROM "main"."sponsor_profile"
          ) sp ON sp.sponsor_id = s.id AND sp.rn = 1
          WHERE 1=1
          ${cteExtraWhere}
          ORDER BY s.created_at DESC, s.id DESC
          LIMIT ${limit} OFFSET ${offset}
        `;

        const countSQL = `
          ${subscriberCanonicalCTE}
          SELECT COUNT(*) AS total
          FROM relevant_sponsors rs
          INNER JOIN "main"."sponsors" s ON s.id = rs.canonical_id
          WHERE 1=1
          ${cteExtraWhere}
        `;

        const [sponsorResult, countResult] = await Promise.all([
          kaman.kdl.executeSQL(sponsorSQL, KDL_LAKEHOUSE),
          kaman.kdl.executeSQL(countSQL, KDL_LAKEHOUSE),
        ]);
        dlog(
          "======================sponsorResult=====================",
          sponsorResult,
        );

        const sponsorRows = (sponsorResult?.data ||
          []) as unknown as RawSponsorRow[];
        total = Number(
          ((countResult?.data?.[0] ?? {}) as unknown as Record<string, unknown>)
            .total ?? 0,
        );
        dlog("Subscriber sponsor rows:", sponsorRows.length, "total:", total);

        if (sponsorRows.length > 0) {
          const idList = sponsorRows.map((r) => r.id).join(",");

          // Events for each canonical sponsor — start from user_events,
          // join events for details, then attach to canonical via the
          // sponsor's own event OR via any alias mapped to that canonical.
          const eventsSQL = `
            SELECT s.id AS canonical_id,
                   e.id AS event_id,
                   ue.id AS event_user_id,
                   ue.user_id AS user_id,
                   e.name AS event_name, e.location AS event_location,
                   e.start_date AS event_start_date, e.end_date AS event_end_date,
                   e.sponsors_portal_link AS event_sponsors_portal_link,
                   e.status AS event_status,
                   NULL AS via_alias_name
            FROM "main"."user_events" ue
            LEFT JOIN "main"."events" e
              ON e.id = ue.event_id
            INNER JOIN "main"."sponsors" s
              ON s.event_id = ue.event_id
            WHERE ue.user_id = ${user.id}
              AND s.id IN (${idList})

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
            FROM "main"."user_events" ue
            LEFT JOIN "main"."events" e
              ON e.id = ue.event_id
            INNER JOIN "main"."sponsors" alias_s
              ON alias_s.event_id = ue.event_id
            INNER JOIN "main"."sponsor_mappings" sm
              ON sm.received_sponsor_id = alias_s.id
            WHERE ue.user_id = ${user.id}
              AND sm.mapped_sponsor_id IN (${idList})
          `;

          dlog("Subscriber events SQL:", eventsSQL);
          const eventsResult = await kaman.kdl.executeSQL(
            eventsSQL,
            KDL_LAKEHOUSE,
          );
          const eventRows = (eventsResult?.data ||
            []) as unknown as RawSponsorRow[];

          const eventsByCanonical = new Map<number, EventInfo[]>();
          const seenByCanonical = new Map<number, Set<string>>();
          for (const row of eventRows) {
            const cid = row.canonical_id as number;
            const eventUserId = (row.event_user_id as number) ?? null;
            const eventId = (row.event_id as string | number) ?? null;
            const dedupeKey =
              eventUserId != null ? `ue:${eventUserId}` : `ev:${eventId}`;

            if (!seenByCanonical.has(cid)) seenByCanonical.set(cid, new Set());
            const seen = seenByCanonical.get(cid)!;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);

            if (!eventsByCanonical.has(cid)) eventsByCanonical.set(cid, []);
            eventsByCanonical.get(cid)!.push({
              event_id: eventId,
              event_name: (row.event_name as string) ?? null,
              event_location: (row.event_location as string) ?? null,
              event_start_date: (row.event_start_date as string) ?? null,
              event_end_date: (row.event_end_date as string) ?? null,
              event_sponsors_portal_link:
                (row.event_sponsors_portal_link as string) ?? null,
              event_status: (row.event_status as string) ?? null,
              // event_user_id: eventUserId,
              user_id: (row.user_id as number) ?? null,
              via_alias_name: (row.via_alias_name as string) ?? null,
            });
          }

          for (const row of sponsorRows) {
            data.push({
              id: row.id as number,
              event_id: row.event_id as number,
              name: (row.name as string) ?? "",
              logo_url: (row.logo_url as string) ?? null,
              website_url: (row.website_url as string) ?? null,
              contactEmail: (row.contactEmail as string) ?? null,
              linkdinUrl: (row.linkdin_url as string) ?? null,
              contact_number: (row.contact_number as string) ?? null,
              description: (row.description as string) ?? null,
              tier: (row.mapped_tier_name as string) ?? null,
              merged_count: Number(row.merged_count ?? 0),
              changed: (row.changed as boolean) ?? false,
              created_at: (row.created_at as string) ?? null,
              updated_at: (row.updated_at as string) ?? null,
              events: eventsByCanonical.get(row.id as number) ?? [],
            });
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

    dlog("\nSTEP 6: Final data length:", data.length);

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

export async function POST(request: NextRequest) {
  try {
    dlog("===================sponsor create=================");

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

    const exists = await tableExists(token, "main", "sponsors");

    if (!exists) {
      const tableDef = TABLES.find((t) => t.table_name === "sponsors");

      if (tableDef) {
        await createTable(token, tableDef);
      }
    }

    const lastRow = await getLastInsertedRow(
      token,
      KDL_LAKEHOUSE,
      "sponsors",
      "main",
    );

    const lastIdRaw = lastRow?.id;
    dlog("=============LastIdRow==============", lastIdRaw);

    const lastId =
      typeof lastIdRaw === "number" ? lastIdRaw : Number(lastIdRaw || 0);

    const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;

    const now = new Date().toISOString();
    dlog("======================body===================", body);

    const sponsorData = {
      id: nextId,
      event_id: body.event_id,
      name: body.name,

      logo_url: body.logo_url || null,
      tier: body.tier || null,
      website_url: body.website_url || null,

      // NEW COLUMNS
      linkdinUrl: body.linkdinUrl || null,
      contactEmail: body.contactEmail || null,
      description: body.description || null,

      changed: body.changed ?? false,

      created_at: now,
      updated_at: now,
    };

    const response = await insertIntoKDL(token, "sponsors", [sponsorData]);
    dlog("===============response", response);

    return NextResponse.json(sponsorData, { status: 201 });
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
    const lakehouse = process.env.KDL_LAKEHOUSE || "mazeevents";
    // =====================================================
    // VALIDATION
    // =====================================================
    if (!body.id) {
      return NextResponse.json(
        { error: "Sponsor ID is required" },
        { status: 400 },
      );
    }

    // =====================================================
    // AUTH
    // =====================================================
    const token = await getToken();

    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const kaman = getKamanClient(token);

    // =====================================================
    // ENSURE sponsor_profile TABLE EXISTS
    // =====================================================
    const profileTableExists = await tableExists(
      token,
      "main",
      "sponsor_profile",
    );
    if (!profileTableExists) {
      const profileTableDef = TABLES.find(
        (t) => t.table_name === "sponsor_profile",
      );
      if (profileTableDef) {
        await createTable(token, profileTableDef);
      }
    }

    // =====================================================
    // CHECK SPONSOR EXISTS
    // =====================================================
    const sponsorResult: { data: any[] } = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `id = ${body.id}`,
    });
    const sponsorName = sponsorResult.data?.[0]?.name ?? "Unknown Sponsor";
    console.log("===============sponsorResult===============");
    console.log(sponsorResult);
    console.log("sponsor name",sponsorName);
    
    console.log("===============sponsorResult===============");

    if (!sponsorResult.data || sponsorResult.data.length === 0) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    // =====================================================
    // CHECK sponsor_profile EXISTS
    // =====================================================
    const existingProfile = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsor_profile",
      where: `sponsor_id = ${body.id}`,
    });

    console.log("===============existingProfile===============");
    console.log(existingProfile);
    console.log("===============existingProfile===============");
    const now = new Date().toISOString();

    // =====================================================
    // IF PROFILE EXISTS → UPDATE
    // =====================================================
    if (existingProfile.data && existingProfile.data.length > 0) {
      const success = await updateInKDL(
        token as string,
        "sponsor_profile",
        {
          linkdin_url: body.linkdinUrl,
          email: body.contactEmail,
          website_url: body.website_url,
          contact_number: body.contactNumber,
          description: body.description,
          updated_at: now,
        },
        `sponsor_id = ${body.id}`,
      );

      if (!success) {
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

    // =====================================================
    // PROFILE DOES NOT EXIST → INSERT
    // =====================================================
    // Let database auto-increment the id by not specifying it

    // =====================================================
    // INSERT NEW PROFILE
    // =====================================================
    const lastRow = await getLastInsertedRow(
      token,
      lakehouse,
      "sponsor_profile",
      "main",
    );
    console.log("==========lastrow==============");
    console.log(lastRow);
    console.log("==========lastrow==============");
    const lastIdRaw = lastRow?.id;
    const lastId =
      typeof lastIdRaw === "number" ? lastIdRaw : Number(lastIdRaw || 0);
    const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;
    console.log("==========nextId==============");
    console.log(nextId);
    console.log("==========nextId==============");
    const insertSuccess = await insertIntoKDL(token, "sponsor_profile", [
      {
        id: nextId,
        sponsor_id: body.id,
        sponsor_name:sponsorName,
        linkdin_url: body.linkdinUrl,
        email: body.contactEmail,
        website_url: body.website_url,
        contact_number: body.contactNumber,
        description: body.description,
        created_at: now,
        updated_at: now,

        // PROFILE DATA
      },
    ]);

    if (!insertSuccess) {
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

    const kaman = getKamanClient(token);

    // Verify sponsor exists
    const existing = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `id = ${id}`,
    });

    if (!existing.data || existing.data.length === 0) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    const success = await updateInKDL(
      token,
      "sponsors",
      {
        auto_refresh,
        updated_at: new Date().toISOString(),
      },
      `id = ${id}`,
    );

    if (!success) {
      return NextResponse.json(
        { error: "Failed to update sponsor auto_refresh" },
        { status: 500 },
      );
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

    const kaman = getKamanClient(token);

    const existing = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `id = ${id}`,
    });

    if (existing.data.length === 0) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    const success = await deleteFromKDL(
      token as string,
      "sponsors",
      `id = ${id}`,
    );

    if (!success) {
      return NextResponse.json(
        { error: "Failed to delete sponsor" },
        { status: 500 },
      );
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
