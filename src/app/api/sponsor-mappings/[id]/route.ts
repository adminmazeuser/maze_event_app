import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { updateInKDL, deleteFromKDL, TABLES } from "@/lib/kdl";
import { getToken } from "@/lib/auth";

const MAPPINGS_TABLE = TABLES.find((t) => t.table_name === "sponsor_mappings");
const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

interface SponsorRow {
  id: number;
  name: string;
}

// PUT: Update an existing sponsor mapping
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json(
        { error: "Mapping ID is required" },
        { status: 400 },
      );
    }

    const body = await request.json();
    const { received_sponsor_id, mapped_sponsor_id, is_primary } = body;

    const isPrimaryProvided =
      is_primary !== undefined && is_primary !== null;

    if (!received_sponsor_id && !mapped_sponsor_id && !isPrimaryProvided) {
      return NextResponse.json(
        {
          error:
            "At least one of received_sponsor_id, mapped_sponsor_id, or is_primary is required",
        },
        { status: 400 },
      );
    }

    const schema = MAPPINGS_TABLE?.schema_name || "main";
    const table = MAPPINGS_TABLE?.table_name || "sponsor_mappings";

    // Verify mapping exists
    const kaman = getKamanClient(token);
    const existing = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: schema,
      tableName: table,
      where: `id = ${id}`,
    });

    if (!existing.data || existing.data.length === 0) {
      return NextResponse.json(
        { error: "Mapping not found" },
        { status: 404 },
      );
    }

    const currentMapping = existing.data[0] as unknown as Record<string, unknown>;

    const updates: Record<string, string | number | boolean> = {
      updated_at: new Date().toISOString(),
    };

    // If sponsor IDs are being updated, verify they exist and refresh cached names
    const idsToCheck: number[] = [];
    if (received_sponsor_id) idsToCheck.push(Number(received_sponsor_id));
    if (mapped_sponsor_id) idsToCheck.push(Number(mapped_sponsor_id));

    if (idsToCheck.length > 0) {
      const sponsorsCheck = await kaman.kdl.executeSQL(
        `SELECT id, name FROM "${schema}"."sponsors" WHERE id IN (${idsToCheck.join(", ")})`,
        KDL_LAKEHOUSE,
      );

      const foundSponsors = (sponsorsCheck.data || []) as unknown as SponsorRow[];

      if (received_sponsor_id) {
        const sponsor = foundSponsors.find(
          (s) => Number(s.id) === Number(received_sponsor_id),
        );
        if (!sponsor) {
          return NextResponse.json(
            { error: `Received sponsor with id ${received_sponsor_id} not found` },
            { status: 404 },
          );
        }
        updates.received_sponsor_id = Number(received_sponsor_id);
        updates.received_name = sponsor.name;
      }

      if (mapped_sponsor_id) {
        const sponsor = foundSponsors.find(
          (s) => Number(s.id) === Number(mapped_sponsor_id),
        );
        if (!sponsor) {
          return NextResponse.json(
            { error: `Mapped sponsor with id ${mapped_sponsor_id} not found` },
            { status: 404 },
          );
        }
        updates.mapped_sponsor_id = Number(mapped_sponsor_id);
        updates.mapped_name = sponsor.name;
      }
    }

    // Handle is_primary changes
    if (isPrimaryProvided) {
      const setPrimary = is_primary === true || is_primary === "true";
      updates.is_primary = setPrimary;

      // If marking this as primary, demote all other mappings for the same received_sponsor_id
      if (setPrimary) {
        const targetReceivedId =
          updates.received_sponsor_id ?? Number(currentMapping.received_sponsor_id);

        await updateInKDL(
          token,
          table,
          { is_primary: false, updated_at: new Date().toISOString() },
          `received_sponsor_id = ${targetReceivedId} AND id != ${id}`,
        );
      }
    }

    const success = await updateInKDL(token, table, updates, `id = ${id}`);

    if (!success) {
      return NextResponse.json(
        { error: "Failed to update mapping" },
        { status: 500 },
      );
    }

    return NextResponse.json({ message: "Mapping updated successfully" });
  } catch (error) {
    console.error("[Sponsor Mappings PUT] Error:", error);
    return NextResponse.json(
      { error: "Failed to update sponsor mapping" },
      { status: 500 },
    );
  }
}

// DELETE: Delete a sponsor mapping
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    const { id } = await params;
    if (!id) {
      return NextResponse.json(
        { error: "Mapping ID is required" },
        { status: 400 },
      );
    }

    const schema = MAPPINGS_TABLE?.schema_name || "main";
    const table = MAPPINGS_TABLE?.table_name || "sponsor_mappings";

    // Verify mapping exists
    const kaman = getKamanClient(token);
    const existing = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: schema,
      tableName: table,
      where: `id = ${id}`,
    });

    if (!existing.data || existing.data.length === 0) {
      return NextResponse.json(
        { error: "Mapping not found" },
        { status: 404 },
      );
    }

    const success = await deleteFromKDL(token, table, `id = ${id}`);

    if (!success) {
      return NextResponse.json(
        { error: "Failed to delete mapping" },
        { status: 500 },
      );
    }

    return NextResponse.json({ message: "Mapping deleted successfully" });
  } catch (error) {
    console.error("[Sponsor Mappings DELETE] Error:", error);
    return NextResponse.json(
      { error: "Failed to delete sponsor mapping" },
      { status: 500 },
    );
  }
}
