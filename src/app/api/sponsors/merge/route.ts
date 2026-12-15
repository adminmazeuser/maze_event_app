import { NextRequest, NextResponse } from "next/server";
import { prisma, createWithNextId } from "@/lib/prisma";
import { getToken } from "@/lib/auth";

/**
 * POST /api/sponsors/merge
 *
 * Body: { source_id, target_id }
 *   - source_id  → the duplicate sponsor that will become an alias
 *   - target_id  → the canonical sponsor that source merges into
 *
 * Pipeline (light merge — keeps existing alias-mapping data model):
 *   1. Validate input + both sponsors exist + ids differ
 *   2. Reject if a mapping (source → target) already exists
 *   3. Insert row into sponsor_mappings
 *   4. Update target sponsor's mapped_sponsor_name to source's name
 *   (3 and 4 run in one transaction)
 */
export async function POST(request: NextRequest) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const body = await request.json();
    const sourceId = body?.source_id ?? body?.received_sponsor_id;
    const targetId = body?.target_id ?? body?.mapped_sponsor_id;

    if (!sourceId || !targetId) {
      return NextResponse.json(
        { error: "source_id and target_id are required" },
        { status: 400 },
      );
    }

    if (Number(sourceId) === Number(targetId)) {
      return NextResponse.json(
        { error: "source_id and target_id must be different" },
        { status: 409 },
      );
    }

    const sourceNum = Number(sourceId);
    const targetNum = Number(targetId);

    const [foundSponsors, exactDup] = await Promise.all([
      prisma.sponsors.findMany({
        where: { id: { in: [sourceNum, targetNum] } },
        select: { id: true, name: true },
      }),
      prisma.sponsor_mappings.findFirst({
        where: { received_sponsor_id: sourceNum, mapped_sponsor_id: targetNum },
        select: { id: true },
      }),
    ]);

    const sourceSponsor = foundSponsors.find((s) => s.id === sourceNum);
    const targetSponsor = foundSponsors.find((s) => s.id === targetNum);

    if (!sourceSponsor) {
      return NextResponse.json(
        { error: `Source sponsor with id ${sourceId} not found` },
        { status: 404 },
      );
    }

    if (!targetSponsor) {
      return NextResponse.json(
        { error: `Target sponsor with id ${targetId} not found` },
        { status: 404 },
      );
    }

    if (exactDup) {
      return NextResponse.json(
        { error: "These sponsors are already merged" },
        { status: 409 },
      );
    }

    const now = new Date();

    // Insert the mapping and update the target together, or neither.
    // On an id collision the whole transaction rolls back and is retried.
    const mappingId = await createWithNextId(prisma.sponsor_mappings, async (id) => {
      await prisma.$transaction([
        prisma.sponsor_mappings.create({
          data: {
            id,
            received_name: sourceSponsor.name,
            mapped_name: targetSponsor.name,
            created_at: now,
            updated_at: now,
            received_sponsor_id: sourceNum,
            mapped_sponsor_id: targetNum,
          },
          select: { id: true },
        }),
        prisma.sponsors.updateMany({
          where: { id: targetNum },
          data: { mapped_sponsor_name: sourceSponsor.name, updated_at: now },
        }),
      ]);
      return id;
    });

    return NextResponse.json(
      {
        success: true,
        mapping: {
          id: mappingId,
          received_name: sourceSponsor.name,
          mapped_name: targetSponsor.name,
          created_at: now.toISOString(),
          updated_at: now.toISOString(),
          received_sponsor_id: sourceNum,
          mapped_sponsor_id: targetNum,
        },
        message: `Merged "${sourceSponsor.name}" into "${targetSponsor.name}"`,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("\n[SPONSOR MERGE API ERROR]", error);
    return NextResponse.json(
      { error: "Failed to merge sponsors" },
      { status: 500 },
    );
  }
}
