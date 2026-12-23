import { NextRequest, NextResponse } from "next/server";
import { formatDate, insertWithNextId, query, queryOne, sql, toDate } from "@/lib/kdlDb";
import { requireAdmin } from "@/lib/adminAuth";
import { ArchiveLookupError, findArchivedSnapshot } from "@/lib/archive";
import { editionYearOf, numOrNull } from "@/lib/sponsorTrends";
import {
  badRequest,
  cleanText,
  cleanUrl,
  notFound,
  parseEditionYear,
  parseId,
  shiftToYear,
  statusFromDates,
} from "@/lib/series";

type Params = { params: Promise<{ id: string }> };

type EditionRow = {
  id: number;
  name: string;
  start_date: string;
  end_date: string;
  location: string | null;
  isFree: boolean | null;
  sponsors_portal_link: string | null;
  edition_year: number | null;
};

/** "YYYY-MM-DD" from the lake → Date (UTC midnight). */
const dateOf = (text: string) => new Date(`${text}T00:00:00Z`);

/** The series' most recent edition that has a sponsor page: the template for a past edition. */
async function referenceEdition(seriesId: number) {
  const rows = await query<EditionRow>(sql`
    SELECT id, name, start_date, end_date, location, "isFree", sponsors_portal_link, edition_year
    FROM events
    WHERE series_id = ${seriesId}
  `);
  const editions = rows.map((e) => ({ ...e, id: Number(e.id), edition_year: numOrNull(e.edition_year) }));
  editions.sort((a, b) => editionYearOf(b) - editionYearOf(a) || b.id - a.id);
  return { editions, reference: editions.find((e) => e.sponsors_portal_link) ?? editions[0] ?? null };
}

/**
 * GET /api/series/:id/backfill?year=2025[&url=…]
 * Suggests the past edition: dates shifted from the latest edition, and the
 * archived sponsor page closest to that edition (Wayback Machine).
 */
export async function GET(request: NextRequest, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const seriesId = parseId((await params).id);
  if (!seriesId) return notFound();

  const sp = request.nextUrl.searchParams;
  const year = parseEditionYear(sp.get("year"));
  if (year === null) return badRequest("year is required");

  try {
    const series = await queryOne<{ id: number; name: string }>(
      sql`SELECT id, name FROM event_series WHERE id = ${seriesId}`,
    );
    if (!series) return notFound();

    const { editions, reference } = await referenceEdition(seriesId);
    const existing = editions.find((e) => editionYearOf(e) === year);
    const pageUrl = cleanUrl(sp.get("url")) ?? reference?.sponsors_portal_link ?? null;

    const start = reference ? shiftToYear(dateOf(reference.start_date), year) : null;
    const end = reference ? shiftToYear(dateOf(reference.end_date), year) : null;

    let snapshot = null;
    let lookupError: string | null = null;
    if (pageUrl) {
      try {
        snapshot = await findArchivedSnapshot(pageUrl, year, end ? formatDate(end) : undefined);
      } catch (error) {
        lookupError = error instanceof ArchiveLookupError ? error.message : "Archive lookup failed.";
        if (!(error instanceof ArchiveLookupError)) console.error("[Backfill GET] lookup failed:", error);
      }
    }

    return NextResponse.json({
      data: {
        year,
        name: `${series.name} ${year}`,
        start_date: start ? formatDate(start) : null,
        end_date: end ? formatDate(end) : null,
        location: reference?.location ?? null,
        page_url: pageUrl,
        snapshot,
        lookup_error: lookupError,
        existing_edition: existing ? { event_id: existing.id, name: existing.name } : null,
      },
    });
  } catch (error: any) {
    console.error(`[Series ${seriesId} backfill GET] failed:`, error);
    return NextResponse.json({ error: "Failed to prepare the past edition", details: error?.message }, { status: 500 });
  }
}

/**
 * POST /api/series/:id/backfill — create a past edition of the series.
 * Body: { edition_year, sponsors_url, name?, start_date?, end_date?, location? }
 * The new event's sponsor link is the archived (or other) page; scraping it
 * is a separate call (/api/scrape) so its result or error reaches the user.
 */
export async function POST(request: NextRequest, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const seriesId = parseId((await params).id);
  if (!seriesId) return notFound();

  try {
    const body = await request.json().catch(() => ({}));
    const year = parseEditionYear(body?.edition_year);
    if (year === null) return badRequest("Edition year is not valid");
    const sponsorsUrl = cleanUrl(body?.sponsors_url);
    if (!sponsorsUrl) return badRequest("A sponsor page URL is required");

    const series = await queryOne<{ id: number; name: string }>(
      sql`SELECT id, name FROM event_series WHERE id = ${seriesId}`,
    );
    if (!series) return notFound();

    const { editions, reference } = await referenceEdition(seriesId);
    const existing = editions.find((e) => editionYearOf(e) === year);
    if (existing) {
      return NextResponse.json(
        { error: `The ${year} edition already exists ("${existing.name}"). Scrape it instead.`, event_id: existing.id },
        { status: 409 },
      );
    }

    const start =
      toDate(body?.start_date) ??
      (reference ? shiftToYear(dateOf(reference.start_date), year) : new Date(Date.UTC(year, 0, 1)));
    const end = toDate(body?.end_date) ?? (reference ? shiftToYear(dateOf(reference.end_date), year) : start);
    if (end.getTime() < start.getTime()) return badRequest("End date cannot be before start date");
    // The edition year is the start date's year, so the start date must be in the year asked for
    if (start.getUTCFullYear() !== year) return badRequest(`The start date must be in ${year}`);

    // Same rule as creating an event: a name may repeat only for a different edition year
    const name = cleanText(body?.name) ?? `${series.name} ${year}`;
    const nameTaken = await queryOne(
      sql`SELECT id FROM events WHERE name = ${name} AND edition_year = ${year} LIMIT 1`,
    );
    if (nameTaken) return badRequest(`An event named "${name}" for ${year} already exists. Choose another name.`);

    const status = statusFromDates(start, end);
    const id = await insertWithNextId("events", {
      name,
      description: null,
      start_date: formatDate(start),
      end_date: formatDate(end),
      location: cleanText(body?.location) ?? reference?.location ?? null,
      sponsors_portal_link: sponsorsUrl,
      isFree: reference?.isFree ?? true,
      status,
      created_at: new Date(),
      series_id: seriesId,
      edition_year: year,
    });

    return NextResponse.json(
      { data: { id, name, status, edition_year: year, sponsors_portal_link: sponsorsUrl } },
      { status: 201 },
    );
  } catch (error: any) {
    console.error(`[Series ${seriesId} backfill POST] failed:`, error);
    return NextResponse.json({ error: "Failed to create the past edition", details: error?.message }, { status: 500 });
  }
}
