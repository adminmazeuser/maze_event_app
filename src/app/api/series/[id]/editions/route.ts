import { NextRequest, NextResponse } from "next/server";
import { queryOne, sql, updateRows } from "@/lib/kdlDb";
import { requireAdmin } from "@/lib/adminAuth";
import { editionYearOf } from "@/lib/sponsorTrends";
import { badRequest, notFound, parseId } from "@/lib/series";

type Params = { params: Promise<{ id: string }> };

/**
 * POST /api/series/:id/editions — add an existing event to the series
 * (moving it out of any other series).
 * Body: { event_id } — the edition year is the event's start date's year
 * (it is not chosen: to change it, change the event's dates).
 */
export async function POST(request: NextRequest, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const seriesId = parseId((await params).id);
  if (!seriesId) return notFound();

  try {
    const body = await request.json().catch(() => ({}));
    const eventId = parseId(body?.event_id);
    if (!eventId) return badRequest("event_id is required");

    const [series, event] = await Promise.all([
      queryOne(sql`SELECT id FROM event_series WHERE id = ${seriesId}`),
      queryOne<{ id: number; name: string; start_date: string }>(
        sql`SELECT id, name, start_date FROM events WHERE id = ${eventId}`,
      ),
    ]);
    if (!series) return notFound();
    if (!event) return notFound("Event not found");

    const editionYear = editionYearOf(event);
    await updateRows("events", { series_id: seriesId, edition_year: editionYear }, sql`id = ${eventId}`);
    return NextResponse.json({ message: "Edition added", event_id: eventId, edition_year: editionYear });
  } catch (error: any) {
    console.error(`[Series ${seriesId} editions POST] failed:`, error);
    return NextResponse.json({ error: "Failed to add edition", details: error?.message }, { status: 500 });
  }
}

/** DELETE /api/series/:id/editions?event_id=N — take the event out of the series (the event is kept). */
export async function DELETE(request: NextRequest, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const seriesId = parseId((await params).id);
  if (!seriesId) return notFound();

  try {
    const eventId = parseId(request.nextUrl.searchParams.get("event_id"));
    if (!eventId) return badRequest("event_id is required");

    const edition = await queryOne(sql`SELECT id FROM events WHERE id = ${eventId} AND series_id = ${seriesId}`);
    if (!edition) return notFound("This event is not an edition of the series");

    await updateRows("events", { series_id: null }, sql`id = ${eventId} AND series_id = ${seriesId}`);
    return NextResponse.json({ message: "Edition removed from series", event_id: eventId });
  } catch (error: any) {
    console.error(`[Series ${seriesId} editions DELETE] failed:`, error);
    return NextResponse.json({ error: "Failed to remove edition", details: error?.message }, { status: 500 });
  }
}
