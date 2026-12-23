import { NextRequest, NextResponse } from "next/server";
import { equalsIgnoreCase, ident, insertWithNextId, query, queryOne, sql, updateRows } from "@/lib/kdlDb";
import { requireAdmin } from "@/lib/adminAuth";
import { editionYearOf, numOrNull } from "@/lib/sponsorTrends";
import { badRequest, cleanText, cleanUrl, parseId } from "@/lib/series";

type SeriesRow = {
  id: number;
  name: string;
  website_url: string | null;
  description: string | null;
  created_at: string | null;
  updated_at: string | null;
};

type EventRow = {
  id: number;
  name: string;
  start_date: string;
  end_date: string;
  status: string;
  series_id: number | null;
  edition_year: number | null;
  sponsors_portal_link: string | null;
};

/**
 * GET /api/series — every series with its editions (year, sponsor count),
 * plus the events that are not in any series yet. Admin only.
 */
export async function GET() {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const [series, events, sponsorCounts] = await Promise.all([
      query<SeriesRow>(sql`
        SELECT id, name, website_url, description, created_at, updated_at
        FROM event_series
        ORDER BY name ASC
      `),
      query<EventRow>(sql`
        SELECT id, name, start_date, end_date, status, series_id, edition_year, sponsors_portal_link
        FROM events
        ORDER BY start_date ASC, id ASC
      `),
      query<{ event_id: number; n: number }>(
        sql`SELECT event_id, COUNT(*) AS n FROM sponsors GROUP BY event_id`,
      ),
    ]);

    const countByEvent = new Map(sponsorCounts.map((r) => [Number(r.event_id), Number(r.n)]));
    const withCounts = events.map((e) => ({
      id: Number(e.id),
      name: e.name,
      start_date: e.start_date,
      end_date: e.end_date,
      status: e.status,
      series_id: numOrNull(e.series_id),
      year: editionYearOf(e),
      sponsors_portal_link: e.sponsors_portal_link,
      sponsor_count: countByEvent.get(Number(e.id)) ?? 0,
    }));

    const editionsBySeries = new Map<number, typeof withCounts>();
    for (const e of withCounts) {
      if (e.series_id == null) continue;
      const list = editionsBySeries.get(e.series_id);
      if (list) list.push(e);
      else editionsBySeries.set(e.series_id, [e]);
    }

    const data = series.map((s) => {
      const id = Number(s.id);
      const editions = (editionsBySeries.get(id) ?? []).sort((a, b) => a.year - b.year || a.id - b.id);
      return { ...s, id, editions };
    });

    // An edition whose series was deleted counts as unassigned
    const seriesIds = new Set(data.map((s) => s.id));
    return NextResponse.json({
      data,
      unassigned: withCounts.filter((e) => e.series_id == null || !seriesIds.has(e.series_id)),
    });
  } catch (error: any) {
    console.error("[Series GET] failed:", error);
    return NextResponse.json({ error: "Failed to load series", details: error?.message }, { status: 500 });
  }
}

/**
 * POST /api/series — create a series.
 * Body: { name, website_url?, description?, event_ids?: number[] }
 * Listed events are linked to it; each one's edition year is its start date's year.
 *
 * The lake has no transactions: the series is saved first, then each event is
 * linked one by one. If a link fails, the series still exists and the rest can
 * be linked from the Trends page.
 */
export async function POST(request: NextRequest) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => ({}));
    const name = cleanText(body?.name);
    if (!name) return badRequest("Series name is required");
    if (body?.website_url && !cleanUrl(body.website_url)) return badRequest("Website must be a valid URL");

    const eventIds: number[] = Array.isArray(body?.event_ids)
      ? body.event_ids.map(parseId).filter((n: number | null): n is number => n !== null)
      : [];

    const duplicate = await queryOne(
      sql`SELECT id FROM event_series WHERE ${equalsIgnoreCase(ident("name"), name)} LIMIT 1`,
    );
    if (duplicate) return badRequest("A series with this name already exists");

    const now = new Date();
    const row = {
      name,
      website_url: cleanUrl(body?.website_url),
      description: cleanText(body?.description),
      created_at: now,
      updated_at: now,
    };
    const id = await insertWithNextId("event_series", row);

    let linked = 0;
    const linkErrors: string[] = [];
    if (eventIds.length) {
      const events = await query<{ id: number; name: string; start_date: string }>(
        sql`SELECT id, name, start_date FROM events WHERE id IN (${eventIds})`,
      );
      for (const e of events) {
        try {
          const year = editionYearOf(e);
          await updateRows("events", { series_id: id, edition_year: year }, sql`id = ${Number(e.id)}`);
          linked += 1;
        } catch (error: any) {
          console.error(`[Series POST] linking event ${e.id} to series ${id} failed:`, error?.message);
          linkErrors.push(`${e.name}: ${error?.message || "failed"}`);
        }
      }
    }

    return NextResponse.json(
      { data: { id, ...row, created_at: now.toISOString(), updated_at: now.toISOString() }, linked, linkErrors },
      { status: 201 },
    );
  } catch (error: any) {
    console.error("[Series POST] failed:", error);
    return NextResponse.json({ error: "Failed to create series", details: error?.message }, { status: 500 });
  }
}
