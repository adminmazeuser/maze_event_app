import { NextRequest, NextResponse } from "next/server";
import {
  deleteRows,
  equalsIgnoreCase,
  insertWithNextId,
  query,
  queryOne,
  sql,
  toDateText,
  updateRows,
} from "@/lib/kdlDb";

/**
 * Yearly editions
 * ---------------
 * An event's edition year is always its start date's year: it is never sent
 * by the form, it is written here on create and on every update.
 *
 * A recurring event keeps its name across years ("Growth Frontiers" 2026 and
 * 2027), so a name may repeat, but only once per year.
 *
 * Series: a new event joins the series of an event with the same name from
 * another year, if that one is in a series. Otherwise series are managed on
 * the Trends page. An update never changes the series.
 */

/** "YYYY-MM-DD" → its year. */
const yearOf = (dateText: string) => Number(dateText.slice(0, 4));

/** Another event with this name whose start date is in `year` (other than `exceptId`)? */
async function findDuplicateEvent(name: string, year: number, exceptId?: number) {
  return queryOne<{ id: number }>(sql`
    SELECT id FROM events
    WHERE name = ${name}
      AND start_date >= ${`${year}-01-01`} AND start_date <= ${`${year}-12-31`}
      ${exceptId !== undefined ? sql`AND id <> ${exceptId}` : sql``}
    LIMIT 1
  `);
}

/** Series of the latest other-year event with the same name (case-insensitive) that is in one, or null. */
async function seriesOfSameNamedEvent(name: string): Promise<number | null> {
  const row = await queryOne<{ series_id: number }>(sql`
    SELECT e.series_id AS series_id
    FROM events e
    JOIN event_series s ON s.id = e.series_id
    WHERE ${equalsIgnoreCase(sql`e.name`, name.trim())}
    ORDER BY e.start_date DESC, e.id DESC
    LIMIT 1
  `);
  return row?.series_id != null ? Number(row.series_id) : null;
}

// POST: Create a new event
export async function POST(request: NextRequest) {
  const tag = "[Events POST]";
  const startTime = Date.now();
  console.log(`${tag} Request received`);

  try {
    const body = await request.json();
    console.log(`${tag} Parsed body:`, body);

    if (!body.name || !body.start_date || !body.end_date || !body.status) {
      console.warn(`${tag} Validation failed: missing required fields`, {
        name: body.name,
        start_date: body.start_date,
        end_date: body.end_date,
        status: body.status,
      });
      return NextResponse.json(
        { error: "Missing required fields (name, start_date, end_date, status)" },
        { status: 400 },
      );
    }
    console.log(`${tag} Required fields present`);

    // The lake has no column constraints: reject what Postgres used to reject
    const startDateText = toDateText(body.start_date);
    const endDateText = toDateText(body.end_date);
    console.log(`${tag} Date conversion:`, {
      start_date: body.start_date,
      startDateText,
      end_date: body.end_date,
      endDateText,
    });

    if (!startDateText || !endDateText) {
      console.warn(`${tag} Validation failed: invalid start_date or end_date`);
      return NextResponse.json({ error: "Invalid start_date or end_date" }, { status: 400 });
    }
    console.log(`${tag} Dates valid`);

    const editionYear = yearOf(startDateText);

    console.log(`${tag} Checking for existing event with name: "${body.name}" in ${editionYear}`);
    const existingEvent = await findDuplicateEvent(body.name, editionYear);
    console.log(`${tag} Duplicate check result:`, existingEvent ?? "none found");

    if (existingEvent) {
      console.warn(`${tag} Duplicate event name: "${body.name}" (existing id: ${existingEvent.id})`);
      return NextResponse.json(
        { error: `An event named "${body.name}" already exists in ${editionYear}` },
        { status: 400 },
      );
    }

    // Same event from another year already in a series → this edition joins it
    const seriesId = await seriesOfSameNamedEvent(body.name);
    console.log(`${tag} Series: ${seriesId ?? "none"}, edition year ${editionYear}`);

    const createdAt = new Date();

    const insertData = {
      name: body.name,
      description: body.description,
      start_date: startDateText,
      end_date: endDateText,
      location: body.location,
      sponsors_portal_link: body.sponsors_portal_link,
      status: body.status,
      created_at: createdAt,
      isFree: body.isFree ?? true,
      series_id: seriesId,
      edition_year: editionYear,
    };

    let newId: number;
    try {
      console.log(`${tag} Inserting event:`, insertData);
      newId = await insertWithNextId("events", insertData);
      console.log(`${tag} Insert succeeded, new id: ${newId}`);
    } catch (error: any) {
      console.error(`${tag} INSERT events FAILED:`, error?.message);
      console.error(`${tag} Insert error details:`, error);
      console.log(`${tag} Failed after ${Date.now() - startTime}ms`);
      return NextResponse.json(
        { error: "Failed to insert event", details: error?.message, insertResult: false },
        { status: 500 },
      );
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
      series_id: seriesId,
      edition_year: editionYear,
      id: newId,
    };

    console.log(`${tag} Response payload:`, { valueData, insertResult: true });
    console.log(`${tag} Completed in ${Date.now() - startTime}ms`);

    // The Events page starts the sponsor scrape itself after this response
    return NextResponse.json({ valueData, insertResult: true }, { status: 201 });
  } catch (error: any) {
    console.error(`${tag} Error creating event:`, error);
    console.log(`${tag} Failed after ${Date.now() - startTime}ms`);
    return NextResponse.json(
      { error: "Failed to create event", details: error?.message },
      { status: 500 },
    );
  }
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

    const startDateText = toDateText(body.start_date);
    if (!startDateText || !toDateText(body.end_date)) {
      return NextResponse.json({ error: "Invalid start_date or end_date" }, { status: 400 });
    }

    // A non-integer id can't match a row
    const existingEvent = Number.isInteger(eventId)
      ? await queryOne(sql`SELECT id FROM events WHERE id = ${eventId}`)
      : null;

    if (!existingEvent) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // The year follows the start date; a rename or new dates must not collide with another edition
    const editionYear = yearOf(startDateText);
    const duplicate = await findDuplicateEvent(body.name, editionYear, eventId);
    if (duplicate) {
      return NextResponse.json(
        { error: `Another event named "${body.name}" already exists in ${editionYear}` },
        { status: 400 },
      );
    }

    // Fields left undefined are not changed
    await updateRows(
      "events",
      {
        name: body.name,
        description: body.description,
        start_date: startDateText,
        end_date: toDateText(body.end_date),
        location: body.location,
        sponsors_portal_link: body.sponsors_portal_link,
        status: body.status,
        isFree: body.isFree,
        edition_year: editionYear,
      },
      sql`id = ${eventId}`,
    );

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

    const event = await queryOne(sql`SELECT id FROM events WHERE id = ${eventId}`);
    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    // Delete everything attached to the event first and the event itself last:
    // its sponsors (with their profiles and merge links), subscriptions and
    // scrape logs. There are no transactions, so if a step fails the event is
    // still there and the delete can simply be retried.
    const sponsorIds = (
      await query<{ id: number }>(sql`SELECT id FROM sponsors WHERE event_id = ${eventId}`)
    ).map((s) => s.id);

    const sponsorMappings = sponsorIds.length
      ? await deleteRows(
          "sponsor_mappings",
          sql`received_sponsor_id IN (${sponsorIds}) OR mapped_sponsor_id IN (${sponsorIds})`,
        )
      : 0;
    const sponsorProfiles = sponsorIds.length
      ? await deleteRows("sponsor_profile", sql`sponsor_id IN (${sponsorIds})`)
      : 0;
    const sponsors = await deleteRows("sponsors", sql`event_id = ${eventId}`);
    const subscriptions = await deleteRows("user_events", sql`event_id = ${eventId}`);
    const scrapeLogs = await deleteRows("scrape_logs", sql`event_id = ${eventId}`);
    await deleteRows("events", sql`id = ${eventId}`);

    const deleted = { sponsors, sponsorProfiles, sponsorMappings, subscriptions, scrapeLogs };

    console.log(`[Events DELETE] event ${eventId} deleted with`, deleted);
    return NextResponse.json({ message: "Event deleted successfully", deleted });
  } catch (error) {
    console.error("Error deleting event:", error);
    return NextResponse.json({ error: "Failed to delete event" }, { status: 500 });
  }
}
