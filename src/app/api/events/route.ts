import { NextRequest, NextResponse } from "next/server";
import { prisma, createWithNextId, toDate } from "@/lib/prisma";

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

    // The Events page starts the sponsor scrape itself after this response
    return NextResponse.json({ valueData, insertResult }, { status: 201 });
  } catch (error) {
    console.error("Error creating event:", error);
    return NextResponse.json({ error: "Failed to create event" }, { status: 500 });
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
