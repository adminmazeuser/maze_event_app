import { after, NextRequest, NextResponse } from "next/server";
import { prisma, createWithNextId, serialize, toDate, Prisma } from "@/lib/prisma";
import { getToken, getCachedKamanUser } from "@/lib/auth";
import { decodeJWT } from "@/util";

const ALLOWED_STATUSES = ["Active", "Upcoming", "Completed"];

const eventSelect = {
  id: true,
  name: true,
  description: true,
  start_date: true,
  end_date: true,
  location: true,
  sponsors_portal_link: true,
  isFree: true,
  status: true,
  created_at: true,
} as const;

/** Parse a date filter param; an unparseable date fails the request as the SQL cast did. */
function parseDateParam(value: string): Date {
  const date = toDate(value);
  if (!date) throw new Error(`invalid input syntax for type date: "${value}"`);
  return date;
}

type SubscriberSponsorRow = {
  id: string;
  event_id: number;
  name: string;
  logo_url: string;
  raw_tier: string;
  canonical_tier: string;
  website_url: string;
  changed: boolean;
  created_at: string;
  updated_at: string;
  event_name: string;
  event_description: string | null;
  start_date: string;
  end_date: string;
  location: string | null;
  status: string;
};

// GET: Retrieve all events
export async function GET(request: NextRequest) {
  try {
    // ============================================================
    // QUERY PARAMS
    // ============================================================

    const { searchParams } = new URL(request.url);

    const page = Math.max(1, Number(searchParams.get("page") || 1));
    const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") || 10)));
    const offset = (page - 1) * limit;
    // Postgres rounded fractional LIMIT/OFFSET values; Prisma needs integers.
    const take = Math.round(limit);
    const skip = Math.round(offset);

    const tier = searchParams.get("tier")?.trim() || null;
    const changedParam = searchParams.get("changed");
    const search = searchParams.get("search")?.trim() || null;
    const statusParam = searchParams.get("status")?.trim() || null;
    const eventName = searchParams.get("eventName")?.trim() || null;
    const startDate = searchParams.get("startDate")?.trim() || null;
    const endDate = searchParams.get("endDate")?.trim() || null;
    const includePast = searchParams.get("includePast") === "true";
    const eventIdsParam = searchParams.get("eventIds")?.trim() || null;

    const requestedEventIds: number[] = eventIdsParam
      ? eventIdsParam
          .split(",")
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n) && n > 0)
      : [];
    // Only whole ids in Int range can match a row (Prisma rejects anything else)
    const matchableEventIds = requestedEventIds.filter((n) => Number.isInteger(n) && n <= 2147483647);

    const status = statusParam && ALLOWED_STATUSES.includes(statusParam) ? statusParam : null;

    const changed =
      changedParam?.toLowerCase() === "true"
        ? true
        : changedParam?.toLowerCase() === "false"
          ? false
          : null;

    // ============================================================
    // AUTH
    // ============================================================

    const token = await getToken();

    let user: any = null;
    let userId: string | number | null = null;
    let effectiveRole: "admin" | "subscriber" | "public" = "public";

    if (token) {
      const kamanUser = await getCachedKamanUser(token);

      if (kamanUser) {
        user = {
          id: String(kamanUser.id || ""),
          email: kamanUser.email || "",
          name: kamanUser.name || kamanUser.username || "",
          roles: kamanUser.roles,
        };
      }

      const decoded = decodeJWT(token);
      userId = decoded?.id || null;

      const roles: string[] = user?.roles?.map((r: any) => r.name) || [];
      const roleSet = new Set(roles);

      if (roleSet.has("Admin") || roleSet.has("Client Administrator")) {
        effectiveRole = "admin";
      } else if (roleSet.has("Subscriber")) {
        effectiveRole = "subscriber";
      }
    }

    // ============================================================
    // SUBSCRIBER FLOW
    // One row per sponsor of the user's subscribed events (events
    // without sponsors appear once), with tier names resolved.
    // ============================================================

    if (effectiveRole === "subscriber" && userId) {
      const filters: Prisma.Sql[] = [
        Prisma.sql`e.id IN (SELECT ue.event_id FROM "public"."user_events" ue WHERE ue.user_id = ${String(userId)})`,
      ];

      if (requestedEventIds.length) {
        filters.push(
          matchableEventIds.length ? Prisma.sql`e.id IN (${Prisma.join(matchableEventIds)})` : Prisma.sql`FALSE`,
        );
      }

      if (!includePast && !status) {
        filters.push(Prisma.sql`e.status IN ('Active', 'Upcoming')`);
      }

      if (tier) {
        filters.push(Prisma.sql`(
          LOWER(COALESCE(t.tier_name, s.tier)) LIKE LOWER(${`%${tier}%`})
          OR s.id IS NULL
        )`);
      }

      if (changed !== null) {
        filters.push(Prisma.sql`(s.changed = ${changed} OR s.id IS NULL)`);
      }

      if (status) {
        filters.push(Prisma.sql`LOWER(e.status) = LOWER(${status})`);
      }

      if (eventName) {
        filters.push(Prisma.sql`LOWER(e.name) LIKE LOWER(${`%${eventName}%`})`);
      }

      if (search) {
        filters.push(Prisma.sql`LOWER(COALESCE(s.name, '')) LIKE LOWER(${`%${search}%`})`);
      }

      if (startDate && endDate) {
        filters.push(Prisma.sql`(
          e.start_date BETWEEN ${startDate}::date AND ${endDate}::date
          OR e.end_date BETWEEN ${startDate}::date AND ${endDate}::date
        )`);
      }

      const whereClause = Prisma.sql`WHERE ${Prisma.join(filters, " AND ")}`;

      const fromClause = Prisma.sql`
        FROM "public"."events" e
        LEFT JOIN "public"."sponsors" s ON e.id = s.event_id
        LEFT JOIN "public"."mapping_tier_name" m ON m.found_name = s.tier
        LEFT JOIN "public"."tiers" t ON t.id = m.tier_id
      `;

      const [countRows, sponsorRows] = await Promise.all([
        prisma.$queryRaw<{ total: bigint }[]>`
          SELECT COUNT(DISTINCT s.id) AS total
          ${fromClause}
          ${whereClause}
        `,
        prisma.$queryRaw<unknown[]>`
          SELECT
            COALESCE(s.id::text, '') AS id,
            e.id AS event_id,
            COALESCE(s.name, '') AS name,
            COALESCE(s.logo_url, '') AS logo_url,
            COALESCE(s.tier, '') AS raw_tier,
            COALESCE(t.tier_name, '') AS canonical_tier,
            COALESCE(s.website_url, '') AS website_url,
            COALESCE(s.changed, false) AS changed,
            COALESCE(s.created_at::text, '') AS created_at,
            COALESCE(s.updated_at::text, '') AS updated_at,
            e.name AS event_name,
            e.description AS event_description,
            e.start_date,
            e.end_date,
            e.location,
            e.status
          ${fromClause}
          ${whereClause}
          ORDER BY e.created_at DESC, e.id DESC, s.id DESC
          LIMIT ${take}
          OFFSET ${skip}
        `,
      ]);

      const totalSponsors = Number(countRows[0]?.total || 0);
      const sponsors = serialize<SubscriberSponsorRow[]>(sponsorRows);

      const responseData = sponsors.map((sponsor) => ({
        id: sponsor.id,
        user_id: userId,
        name: sponsor.name,
        tier: sponsor.canonical_tier || sponsor.raw_tier,
        logo_url: sponsor.logo_url,
        website_url: sponsor.website_url,
        changed: sponsor.changed,
        created_at: sponsor.created_at,
        updated_at: sponsor.updated_at,
        event: {
          id: sponsor.event_id,
          name: sponsor.event_name,
          description: sponsor.event_description,
          start_date: sponsor.start_date,
          end_date: sponsor.end_date,
          location: sponsor.location,
          status: sponsor.status,
          user_id: userId,
        },
      }));

      return NextResponse.json({
        data: responseData,
        pagination: {
          page,
          limit,
          total: totalSponsors,
          totalPages: Math.ceil(totalSponsors / limit),
        },
      });
    }

    // ============================================================
    // ADMIN/PUBLIC FLOW
    // ============================================================

    const conditions: Prisma.eventsWhereInput[] = [];

    if (requestedEventIds.length) {
      conditions.push({ id: { in: matchableEventIds } });
    }

    if (search) {
      conditions.push({
        OR: [
          { name: { contains: search, mode: "insensitive" } },
          { location: { contains: search, mode: "insensitive" } },
        ],
      });
    }

    if (status) {
      conditions.push({ status });
    } else if (!includePast) {
      conditions.push({ status: { in: ["Active", "Upcoming"] } });
    }

    if (startDate && endDate) {
      const range = { gte: parseDateParam(startDate), lte: parseDateParam(endDate) };
      conditions.push({ OR: [{ start_date: range }, { end_date: range }] });
    }

    const where: Prisma.eventsWhereInput = { AND: conditions };

    const [events, total] = await Promise.all([
      prisma.events.findMany({
        where,
        select: eventSelect,
        orderBy: [{ created_at: "desc" }, { id: "desc" }], // latest entry first
        skip,
        take,
      }),
      prisma.events.count({ where }),
    ]);

    if (events.length === 0) {
      return NextResponse.json({
        data: [],
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
        meta: {
          userId,
          effectiveRole,
        },
      });
    }

    const eventIds = events.map((e) => e.id);

    const [userEvents, sponsors] = await Promise.all([
      prisma.user_events.findMany({
        where: { event_id: { in: eventIds } },
        select: { event_id: true, user_id: true, subscribed_at: true },
      }),
      prisma.sponsors.findMany({
        where: { event_id: { in: eventIds } },
        select: {
          id: true,
          event_id: true,
          name: true,
          logo_url: true,
          tier: true,
          website_url: true,
          changed: true,
          created_at: true,
          updated_at: true,
        },
      }),
    ]);

    // One subscription per event (the last row wins, as before)
    const userEventsMap = new Map<number, { user_id: string; subscribed_at: Date }>();
    for (const row of userEvents) {
      userEventsMap.set(row.event_id, { user_id: row.user_id, subscribed_at: row.subscribed_at });
    }

    const sponsorsMap = new Map<number, Omit<(typeof sponsors)[number], "event_id">[]>();
    for (const { event_id, ...sponsor } of sponsors) {
      const list = sponsorsMap.get(event_id);
      if (list) list.push(sponsor);
      else sponsorsMap.set(event_id, [sponsor]);
    }

    const paginatedEvents = events.map((event) => {
      const userEvent = userEventsMap.get(event.id);
      return {
        ...event,
        user_id: userEvent?.user_id,
        subscribed_at: userEvent?.subscribed_at,
        sponsors: sponsorsMap.get(event.id) || [],
      };
    });

    return NextResponse.json({
      data: serialize(paginatedEvents),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
      meta: {
        userId,
        effectiveRole,
      },
    });
  } catch (error: any) {
    console.error("\n================ GET EVENTS ERROR ================");
    console.error(error);

    return NextResponse.json(
      {
        error: error?.status === 401 ? "Authentication required" : "Failed to retrieve events",
        details: error?.message || "Unknown error",
      },
      {
        status: error?.status || 500,
      },
    );
  }
}

// POST: Create a new event
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    if (!body.name || !body.start_date || !body.end_date || !body.status) {
      return NextResponse.json(
        { error: "Missing required fields (name, start_date, end_date, status)" },
        { status: 400 },
      );
    }

    const existingEvent = await prisma.events.findFirst({
      where: { name: body.name },
      select: { id: true },
    });

    if (existingEvent) {
      return NextResponse.json({ error: "Event name must be unique" }, { status: 400 });
    }

    const createdAt = new Date();
    let newId = 0;
    let insertResult = true;

    try {
      await createWithNextId(prisma.events, (id) => {
        newId = id;
        return prisma.events.create({
          data: {
            id,
            name: body.name,
            description: body.description,
            start_date: toDate(body.start_date) as Date,
            end_date: toDate(body.end_date) as Date,
            location: body.location,
            sponsors_portal_link: body.sponsors_portal_link,
            status: body.status,
            created_at: createdAt,
            isFree: body.isFree ?? true,
          },
          select: { id: true },
        });
      });
    } catch (error: any) {
      // The old insert helper logged failures and reported insertResult: false
      console.error("[Events POST] INSERT events FAILED:", error?.message);
      insertResult = false;
    }

    const valueData = {
      name: body.name,
      description: body.description,
      start_date: body.start_date,
      end_date: body.end_date,
      location: body.location,
      sponsors_portal_link: body.sponsors_portal_link,
      status: body.status,
      created_at: createdAt.toISOString(),
      isFree: body.isFree ?? true,
      id: newId,
    };

    // New event with a sponsors link → scrape it right away, in the background
    const scrapeQueued =
      insertResult && typeof body.sponsors_portal_link === "string" && body.sponsors_portal_link.trim() !== "";
    if (scrapeQueued) {
      scrapeNewEventInBackground(request, newId);
    }

    return NextResponse.json({ valueData, insertResult, scrapeQueued }, { status: 201 });
  } catch (error) {
    console.error("Error creating event:", error);
    return NextResponse.json({ error: "Failed to create event" }, { status: 500 });
  }
}

/**
 * Scrape a newly created event's sponsors in the background.
 * Runs after the POST response is sent (Next.js `after`), so creating the
 * event never waits for or fails because of the scrape. It goes through
 * /api/scrape, the same path the Scrape button and scrape-all use, with the
 * creator's cookies so the scrape runs as that user.
 */
function scrapeNewEventInBackground(request: NextRequest, eventId: number) {
  const cookie = request.headers.get("cookie") || "";
  const scrapeUrl = new URL("/api/scrape", request.nextUrl.origin).toString();

  after(async () => {
    const startedAt = Date.now();
    try {
      console.log(`[Events POST] Auto-scrape started for event ${eventId}`);
      const res = await fetch(scrapeUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ event_id: eventId }),
      });
      const data = await res.json().catch(() => ({}));
      const seconds = Math.round((Date.now() - startedAt) / 1000);
      if (!res.ok) {
        console.error(
          `[Events POST] Auto-scrape failed for event ${eventId} (${res.status}, ${seconds}s):`,
          data?.error || res.statusText,
        );
        return;
      }
      const c = data?.changes || {};
      console.log(
        `[Events POST] Auto-scrape done for event ${eventId} in ${seconds}s: added=${c.added ?? 0}, modified=${c.modified ?? 0}, removed=${c.removed ?? 0}`,
      );
    } catch (error: any) {
      console.error(`[Events POST] Auto-scrape error for event ${eventId}:`, error?.message || error);
    }
  });
}

// PUT: Update an existing event
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();

    // Validate required fields
    if (!body.id || !body.name || !body.start_date || !body.end_date || !body.status) {
      return NextResponse.json(
        {
          error: "Missing required fields (id, name, start_date, end_date, status)",
        },
        { status: 400 },
      );
    }

    const eventId = Number(body.id);
    if (!Number.isFinite(eventId)) {
      return NextResponse.json({ error: "Invalid event id" }, { status: 400 });
    }

    // A non-integer id can't match a row
    const existingEvent = Number.isInteger(eventId)
      ? await prisma.events.findUnique({ where: { id: eventId }, select: { id: true } })
      : null;

    if (!existingEvent) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Fields left undefined are not changed
    await prisma.events.update({
      where: { id: eventId },
      data: {
        name: body.name,
        description: body.description,
        start_date: toDate(body.start_date) as Date,
        end_date: toDate(body.end_date) as Date,
        location: body.location,
        sponsors_portal_link: body.sponsors_portal_link,
        status: body.status,
        isFree: body.isFree,
      },
      select: { id: true },
    });

    return NextResponse.json({ message: "Event updated successfully" });
  } catch (error) {
    console.error("Error updating event:", error);
    return NextResponse.json({ error: "Failed to update event" }, { status: 500 });
  }
}

// DELETE: Delete an event
export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const idParam = searchParams.get("id");

    // Validate the ID parameter
    if (!idParam) {
      return NextResponse.json({ error: "Event ID is required" }, { status: 400 });
    }

    const eventId = Number(idParam);
    if (!Number.isFinite(eventId)) {
      return NextResponse.json({ error: "Invalid event id" }, { status: 400 });
    }

    // A non-integer id can't match a row
    if (!Number.isInteger(eventId)) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Delete the event and everything attached to it, all or nothing:
    // its sponsors (with their profiles and merge links), subscriptions and scrape logs.
    const deleted = await prisma.$transaction(async (tx) => {
      const { count } = await tx.events.deleteMany({ where: { id: eventId } });
      if (count === 0) return null;

      const sponsorIds = (
        await tx.sponsors.findMany({ where: { event_id: eventId }, select: { id: true } })
      ).map((s) => s.id);

      const mappings = sponsorIds.length
        ? await tx.sponsor_mappings.deleteMany({
            where: {
              OR: [
                { received_sponsor_id: { in: sponsorIds } },
                { mapped_sponsor_id: { in: sponsorIds } },
              ],
            },
          })
        : { count: 0 };
      const profiles = sponsorIds.length
        ? await tx.sponsor_profile.deleteMany({ where: { sponsor_id: { in: sponsorIds } } })
        : { count: 0 };
      const sponsors = await tx.sponsors.deleteMany({ where: { event_id: eventId } });
      const subscriptions = await tx.user_events.deleteMany({ where: { event_id: eventId } });
      const scrapeLogs = await tx.scrape_logs.deleteMany({ where: { event_id: eventId } });

      return {
        sponsors: sponsors.count,
        sponsorProfiles: profiles.count,
        sponsorMappings: mappings.count,
        subscriptions: subscriptions.count,
        scrapeLogs: scrapeLogs.count,
      };
    });

    if (!deleted) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    console.log(`[Events DELETE] event ${eventId} deleted with`, deleted);
    return NextResponse.json({ message: "Event deleted successfully", deleted });
  } catch (error) {
    console.error("Error deleting event:", error);
    return NextResponse.json({ error: "Failed to delete event" }, { status: 500 });
  }
}
