import { NextRequest, NextResponse } from "next/server";
import { deleteRows, equalsIgnoreCase, ident, queryOne, sql, updateRows } from "@/lib/kdlDb";
import { requireAdmin } from "@/lib/adminAuth";
import { getSeriesTrends } from "@/lib/sponsorTrends";
import { badRequest, cleanText, cleanUrl, notFound, parseId } from "@/lib/series";

type Params = { params: Promise<{ id: string }> };

/** GET /api/series/:id — the series with year-by-year sponsor trends. Admin only. */
export async function GET(_request: NextRequest, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const id = parseId((await params).id);
  if (!id) return notFound();

  try {
    const trends = await getSeriesTrends(id);
    if (!trends) return notFound();
    return NextResponse.json({ data: trends });
  } catch (error: any) {
    console.error(`[Series GET ${id}] failed:`, error);
    return NextResponse.json({ error: "Failed to load sponsor trends", details: error?.message }, { status: 500 });
  }
}

/** PUT /api/series/:id — rename / change website or description. */
export async function PUT(request: NextRequest, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const id = parseId((await params).id);
  if (!id) return notFound();

  try {
    const body = await request.json().catch(() => ({}));
    const data: { name?: string; website_url?: string | null; description?: string | null; updated_at: Date } = {
      updated_at: new Date(),
    };

    if (body?.name !== undefined) {
      const name = cleanText(body.name);
      if (!name) return badRequest("Series name is required");
      const duplicate = await queryOne(
        sql`SELECT id FROM event_series WHERE ${equalsIgnoreCase(ident("name"), name)} AND id <> ${id} LIMIT 1`,
      );
      if (duplicate) return badRequest("A series with this name already exists");
      data.name = name;
    }
    if (body?.website_url !== undefined) {
      if (body.website_url && !cleanUrl(body.website_url)) return badRequest("Website must be a valid URL");
      data.website_url = cleanUrl(body.website_url);
    }
    if (body?.description !== undefined) data.description = cleanText(body.description);

    const exists = await queryOne(sql`SELECT id FROM event_series WHERE id = ${id}`);
    if (!exists) return notFound();

    await updateRows("event_series", data, sql`id = ${id}`);

    const series = await queryOne(
      sql`SELECT id, name, website_url, description, created_at, updated_at FROM event_series WHERE id = ${id}`,
    );
    return NextResponse.json({ data: series });
  } catch (error: any) {
    console.error(`[Series PUT ${id}] failed:`, error);
    return NextResponse.json({ error: "Failed to update series", details: error?.message }, { status: 500 });
  }
}

/**
 * DELETE /api/series/:id — delete the series only. Its events (and their
 * sponsors) stay; they just stop being grouped.
 *
 * No transactions: the editions are unlinked first and the series row is
 * deleted last, so a failure part way leaves the series in place and the
 * delete can be retried.
 */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const auth = await requireAdmin();
  if (!auth.ok) return auth.response;

  const id = parseId((await params).id);
  if (!id) return notFound();

  try {
    const exists = await queryOne(sql`SELECT id FROM event_series WHERE id = ${id}`);
    if (!exists) return notFound();

    const unlinkedEvents = await updateRows("events", { series_id: null }, sql`series_id = ${id}`);
    await deleteRows("event_series", sql`id = ${id}`);

    return NextResponse.json({ message: "Series deleted", unlinkedEvents });
  } catch (error: any) {
    console.error(`[Series DELETE ${id}] failed:`, error);
    return NextResponse.json({ error: "Failed to delete series", details: error?.message }, { status: 500 });
  }
}
