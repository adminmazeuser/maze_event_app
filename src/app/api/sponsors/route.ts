import { NextRequest, NextResponse } from "next/server";
import { prisma, createWithNextId } from "@/lib/prisma";
import { getToken } from "@/lib/auth";


// GET moved: admins → /api/sponsors/admin, subscribers → /api/sponsors/subscriber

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
