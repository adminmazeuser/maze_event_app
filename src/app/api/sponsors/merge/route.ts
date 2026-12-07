import { NextRequest, NextResponse } from "next/server";
import { pgCreateTable, pgDb, pgSyncTableSchema, pgGetLastInsertedRow, pgInsert, pgTableExists, pgUpdate } from "@/lib/db";
import { getKamanClient } from "@/lib/kaman";
import { TABLES } from "@/lib/kdl";
import { getToken } from "@/lib/auth";

const MAPPINGS_TABLE = TABLES.find((t) => t.table_name === "sponsor_mappings");
const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

interface SponsorRow {
  id: number;
  name: string;
  event_id: number;
}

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
 */
export async function POST(request: NextRequest) {
  try {
    console.log("\n============= SPONSOR MERGE API =============");

    /**
     * ============================================================
     * STEP 1: AUTHENTICATION
     * ============================================================
     */

    console.log("[STEP 1] Checking authentication token...");

    const token = await getToken();

    if (!token) {
      console.log("[AUTH FAILED] No token found");

      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    console.log("[AUTH SUCCESS] Token verified");

    /**
     * ============================================================
     * STEP 2: REQUEST BODY
     * ============================================================
     */

    console.log("[STEP 2] Parsing request body...");

    const body = await request.json();

    console.log("[REQUEST BODY]", body);

    const sourceId = body?.source_id ?? body?.received_sponsor_id;
    const targetId = body?.target_id ?? body?.mapped_sponsor_id;

    console.log("[SOURCE ID]", sourceId);
    console.log("[TARGET ID]", targetId);

    if (!sourceId || !targetId) {
      console.log("[VALIDATION FAILED] Missing source_id or target_id");

      return NextResponse.json(
        { error: "source_id and target_id are required" },
        { status: 400 },
      );
    }

    if (Number(sourceId) === Number(targetId)) {
      console.log("[VALIDATION FAILED] Source and target are same");

      return NextResponse.json(
        { error: "source_id and target_id must be different" },
        { status: 409 },
      );
    }

    /**
     * ============================================================
     * STEP 3: TABLE CONFIG
     * ============================================================
     */

    const schema = MAPPINGS_TABLE?.schema_name || "main";
    const table = MAPPINGS_TABLE?.table_name || "sponsor_mappings";

    console.log("[SCHEMA]", schema);
    console.log("[TABLE]", table);

    /**
     * ============================================================
     * STEP 4: CHECK TABLE EXISTS
     * ============================================================
     */

    console.log("[STEP 4] Checking mapping table exists...");

    const exists = await pgTableExists(token, schema, table);
    const tableDef = TABLES.find((t) => t.table_name === table);

    console.log("[TABLE EXISTS]", exists);

    if (!exists) {
      console.log("[TABLE MISSING] Creating table...");

      if (tableDef) {
        await pgCreateTable(token, tableDef);
        console.log("[TABLE CREATED SUCCESSFULLY]");
      }
    } else if (tableDef) {
      // Table exists — make sure its columns match the current TABLES definition
      // (adds received_sponsor_id / mapped_sponsor_id etc. if missing).
      console.log("[TABLE EXISTS] Syncing schema for new columns...");
      await pgSyncTableSchema(token, tableDef);
      console.log("[SCHEMA SYNC COMPLETE]");
    }

    /**
     * ============================================================
     * STEP 5: INITIALIZE CLIENT
     * ============================================================
     */

    console.log("[STEP 5] Initializing Kaman client...");

    const kaman = getKamanClient(token);

    console.log("[KAMAN CLIENT READY]");

    /**
     * ============================================================
     * STEP 6: FETCH SPONSORS
     * ============================================================
     */

    console.log("[STEP 6] Fetching sponsor details...");

    const sponsorsSQL = `
      SELECT id, name, event_id
      FROM "${schema}"."sponsors"
      WHERE id IN (${Number(sourceId)}, ${Number(targetId)})
    `;

    console.log("[SPONSOR QUERY]", sponsorsSQL);

    const sponsorsCheck = await pgDb.executeSQL(
      sponsorsSQL,
      KDL_LAKEHOUSE,
    );

    const foundSponsors = (sponsorsCheck.data || []) as unknown as SponsorRow[];

    console.log("[FOUND SPONSORS]", foundSponsors);

    const sourceSponsor = foundSponsors.find(
      (s) => Number(s.id) === Number(sourceId),
    );

    const targetSponsor = foundSponsors.find(
      (s) => Number(s.id) === Number(targetId),
    );

    console.log("[SOURCE SPONSOR]", sourceSponsor);
    console.log("[TARGET SPONSOR]", targetSponsor);

    if (!sourceSponsor) {
      console.log("[SOURCE NOT FOUND]", sourceId);

      return NextResponse.json(
        { error: `Source sponsor with id ${sourceId} not found` },
        { status: 404 },
      );
    }

    if (!targetSponsor) {
      console.log("[TARGET NOT FOUND]", targetId);

      return NextResponse.json(
        { error: `Target sponsor with id ${targetId} not found` },
        { status: 404 },
      );
    }

    /**
     * ============================================================
     * STEP 7: CHECK DUPLICATE MAPPING
     * ============================================================
     */

    console.log("[STEP 7] Checking duplicate mappings...");

    const exactDup = await pgDb.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: schema,
      tableName: table,
      where: `received_sponsor_id = ${Number(sourceId)}
              AND mapped_sponsor_id = ${Number(targetId)}`,
    });

    console.log("[DUPLICATE CHECK RESULT]", exactDup.data);

    if (exactDup.data && exactDup.data.length > 0) {
      console.log("[DUPLICATE FOUND] Sponsors already merged");

      return NextResponse.json(
        { error: "These sponsors are already merged" },
        { status: 409 },
      );
    }

    /**
     * ============================================================
     * STEP 8: GENERATE NEXT ID
     * ============================================================
     */

    console.log("[STEP 8] Generating next mapping ID...");

    const lastRow = await pgGetLastInsertedRow(
      token,
      KDL_LAKEHOUSE,
      table,
      schema,
    );

    console.log("[LAST ROW]", lastRow);

    const lastIdRaw = (lastRow as Record<string, unknown>)?.id;

    const lastId =
      typeof lastIdRaw === "number" ? lastIdRaw : Number(lastIdRaw || 0);

    const nextId = Number.isFinite(lastId) ? lastId + 1 : 1;

    console.log("[NEXT ID]", nextId);

    /**
     * ============================================================
     * STEP 9: CREATE NEW MAPPING
     * ============================================================
     */

    console.log("[STEP 9] Preparing mapping payload...");

    const now = new Date().toISOString();

    const newMapping = {
      id: nextId,

      received_name: sourceSponsor.name,
      mapped_name: targetSponsor.name,
      created_at: now,
      updated_at: now,
      received_sponsor_id: Number(sourceId),
      mapped_sponsor_id: Number(targetId),
    };

    console.log("[NEW MAPPING]", newMapping);

    /**
     * ============================================================
     * STEP 10: INSERT MAPPING
     * ============================================================
     */

    console.log("[STEP 10] Inserting mapping into DB...");

    await pgInsert(token, table, [newMapping]);

    console.log("[MAPPING INSERTED SUCCESSFULLY]");

    /**
     * ============================================================
     * STEP 11: UPDATE TARGET SPONSOR
     * ============================================================
     */

    console.log("[STEP 11] Updating sponsor record...");

    await pgUpdate(
      token,
      "sponsors",
      {
        mapped_sponsor_name: sourceSponsor.name,
        updated_at: now,
      },
      `id = ${Number(targetId)}`,
    );

    console.log("[SPONSOR UPDATED SUCCESSFULLY]");

    /**
     * ============================================================
     * STEP 12: SUCCESS RESPONSE
     * ============================================================
     */

    console.log("[SUCCESS] Sponsors merged successfully");

    return NextResponse.json(
      {
        success: true,
        mapping: newMapping,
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
