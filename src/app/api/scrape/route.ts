import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";
import type { UITool, Field } from "@yoctotta/kaman-connector";
import {
  createTable,
  tableExists,
  TABLES,
} from "@/lib/kdl";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";
const SCRAPE_EXPERT_ID = process.env.SCRAPE_EXPERT_ID || "941_0";

interface ExtractedSponsor {
  name: string;
  tier?: string;
  logo_url?: string;
  website_url?: string;
}

interface ExistingSponsor {
  id: number;
  event_id: number;
  name: string;
  tier: string | null;
  logo_url: string | null;
  website_url: string | null;
  changed: boolean;
  created_at?: string;
  updated_at?: string;
}

// uiTool definition for structured sponsor extraction results
const SPONSOR_EXTRACTION_TOOL: UITool = {
  name: "return_sponsors",
  description: "Return the extracted sponsor/partner data as a structured list. Call this tool with the sponsors you found on the page.",
  inputFields: [
    {
      name: "sponsors",
      description: "Array of sponsor objects extracted from the page",
      type: "array",
      required: true,
      innerFields: [
        { name: "name", description: "Sponsor/partner company name", type: "string", required: true },
        { name: "tier", description: "Sponsorship tier (Gold, Silver, Bronze, Platinum, Diamond, Partner, etc.) or null if not specified", type: "string", required: false },
        { name: "logo_url", description: "URL to the sponsor logo image if found", type: "string", required: false },
        { name: "website_url", description: "URL to the sponsor website if linked on the page", type: "string", required: false },
      ],
    },
  ] as Field[],
  outputFields: [
    { name: "success", description: "Whether the sponsors were received successfully", type: "boolean", required: true },
    { name: "message", description: "Status message", type: "string", required: true },
  ] as Field[],
};

const EXTRACTION_PROMPT = `Extract all sponsor/partner information from the following page.

URL: {URL}

IMPORTANT INSTRUCTIONS:

- You are an automated system with NO human in the loop. Do NOT ask questions or wait for confirmation.
- The provided URL already points directly to the sponsors/partners page, so avoid unnecessary navigation unless required for extraction.
- Always start with the tools available to you. If extraction is incomplete or blocked, fall back to Jina AI:https://r.jina.ai/<url>
-- Do NOT retry excessively. If the page fails to load after 4 attempts, stop and return an empty array. Fail fast — do not keep trying different approaches if the page is not accessible.
- Continue extracting even if content is partial or imperfect. Prefer partial extraction over empty results.
- When sponsors are identified, also inspect nearby links, logos, and surrounding structure to resolve official sponsor URLs whenever possible.
- Once extraction is complete, call the return_sponsors tool with the structured results.
- If no sponsors are found or the page cannot be loaded, call the return_sponsors tool with an empty array.`;
/**
 * Helper: format a value for SQL
 */
function sqlVal(val: any): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

/**
 * Helper: run SQL via the given kaman instance (reuses single connection)
 */
async function execSQL(kaman: any, sql: string): Promise<boolean> {
  try {
    console.log(`[Scrape:SQL] ${sql.substring(0, 300)}`);
    await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);
    console.log(`[Scrape:SQL] OK`);
    return true;
  } catch (error: any) {
    console.error(`[Scrape:SQL] FAILED:`, { status: error?.status, statusText: error?.statusText, message: error?.message });
    return false;
  }
}

// export async function POST(request: NextRequest) {
//   try {
//     const token = await getToken();
//     if (!token) {
//       return NextResponse.json({ error: "Authentication required" }, { status: 401 });
//     }

//     const { event_id } = await request.json();
//     if (!event_id) {
//       return NextResponse.json({ error: "event_id is required" }, { status: 400 });
//     }

//     const baseUrl = process.env.KAMAN_API_URL || 'https://kaman.ai';
//     console.log(`[Scrape] === START === event_id=${event_id} | lakehouse=${KDL_LAKEHOUSE} | baseUrl=${baseUrl} | token=${token.substring(0, 8)}...`);

//     // Single kaman instance for ALL operations (avoids creating multiple clients)
//     const kaman = getKamanClient(token);

//     // Fetch the event
//     console.log(`[Scrape] Fetching event ${event_id}...`);
//     const eventResult = await kaman.kdl.query({
//       lakeName: KDL_LAKEHOUSE,
//       schemaName: "main",
//       tableName: "events",
//       where: `id = ${event_id}`,
//     });

//     if (!eventResult.data || eventResult.data.length === 0) {
//       console.log(`[Scrape] Event ${event_id} not found`);
//       return NextResponse.json({ error: "Event not found" }, { status: 404 });
//     }

//     const event = eventResult.data[0] as any;
//     const sponsorUrl = event.sponsors_portal_link;
//     console.log(`[Scrape] Event: "${event.name}" | portal: ${sponsorUrl}`);

//     if (!sponsorUrl) {
//       return NextResponse.json({ error: "Event has no sponsors portal link configured" }, { status: 400 });
//     }

//     // Ensure tables exist
//     for (const tableName of ["sponsors", "scrape_logs"]) {
//       const exists = await tableExists(token, "main", tableName);
//       console.log(`[Scrape] Table ${tableName} exists: ${exists}`);
//       if (!exists) {
//         const tableDef = TABLES.find((t) => t.table_name === tableName);
//         if (tableDef) {
//           await createTable(token, tableDef);
//           console.log(`[Scrape] Created table: ${tableName}`);
//         }
//       }
//     }

//     // Fetch existing sponsors for this event
//     console.log(`[Scrape] Fetching existing sponsors for event ${event_id}...`);
//     const existingResult = await kaman.kdl.query({
//       lakeName: KDL_LAKEHOUSE,
//       schemaName: "main",
//       tableName: "sponsors",
//       where: `event_id = ${event_id}`,
//     });
//     const existingSponsors: ExistingSponsor[] = (existingResult.data || []) as any[];
//     console.log(`[Scrape] Found ${existingSponsors.length} existing sponsors`);

//     // Extract sponsors using Kaman agent
//     console.log(`[Scrape] Starting agent extraction via expert ${SCRAPE_EXPERT_ID}...`);
//     const extractedSponsors = await extractSponsorsViaAgent(kaman, sponsorUrl);
//     console.log(`[Scrape] Agent extracted ${extractedSponsors.length} sponsors: ${extractedSponsors.map(s => s.name).join(', ') || 'none'}`);

//     const now = new Date().toISOString();

//     if (extractedSponsors.length === 0) {
//       console.log(`[Scrape] No sponsors extracted — saving scrape log only`);
//       await saveScrapeLog(kaman, event_id, now, false, "No sponsors found on the page.", 0);
//       return NextResponse.json({
//         sponsors: existingSponsors,
//         changes: { added: 0, modified: 0, removed: 0 },
//       });
//     }

//     // === SAVE SPONSORS: Delete old + Insert fresh (single kaman instance) ===
//     // This is more reliable than individual upserts which each create new connections
//     const existingByName = new Map(existingSponsors.map((s) => [s.name.toLowerCase(), s]));
//     let addedCount = 0;
//     let modifiedCount = 0;
//     const addedNames: string[] = [];
//     const modifiedNames: string[] = [];

//     // Step 1: Delete all existing sponsors for this event
//     if (existingSponsors.length > 0) {
//       console.log(`[Scrape] Deleting ${existingSponsors.length} existing sponsors for event ${event_id}...`);
//       await execSQL(kaman, `DELETE FROM "main"."sponsors" WHERE event_id = ${event_id}`);
//     }

//     // Step 2: Get next ID base
//     let nextId = 1;
//     try {
//       const lastRow = await kaman.kdl.query({
//         lakeName: KDL_LAKEHOUSE,
//         schemaName: "main",
//         tableName: "sponsors",
//         orderBy: "id DESC",
//         limit: 1,
//       });
//       if (lastRow.data && lastRow.data.length > 0) {
//         const lastId = Number((lastRow.data[0] as any)?.id || 0);
//         nextId = lastId + 1;
//       }
//     } catch {
//       console.log(`[Scrape] Could not get last sponsor ID, starting at 1`);
//     }
//     console.log(`[Scrape] Starting sponsor ID: ${nextId}`);

//     // Step 3: Insert all extracted sponsors one by one (reusing single kaman instance)
//     let insertSuccessCount = 0;
//     for (let i = 0; i < extractedSponsors.length; i++) {
//       const sp = extractedSponsors[i];
//       const existing = existingByName.get(sp.name.toLowerCase());
//       const isNew = !existing;
//       const hasChanges = existing ? (
//         (sp.tier || null) !== (existing.tier || null) ||
//         (sp.logo_url || null) !== (existing.logo_url || null) ||
//         (sp.website_url || null) !== (existing.website_url || null)
//       ) : true;

//       const sponsorId = nextId++;
//       const cols = `"id", "event_id", "name", "logo_url", "tier", "website_url", "changed", "created_at", "updated_at"`;
//       const vals = [
//         sponsorId,
//         event_id,
//         sqlVal(sp.name),
//         sqlVal(sp.logo_url || null),
//         sqlVal(sp.tier || null),
//         sqlVal(sp.website_url || null),
//         hasChanges,
//         sqlVal(existing?.created_at || now),
//         sqlVal(now),
//       ].join(', ');

//       console.log(`[Scrape] [${i + 1}/${extractedSponsors.length}] ${isNew ? 'NEW' : 'EXISTING'} "${sp.name}" (changed=${hasChanges})`);
//       const ok = await execSQL(kaman, `INSERT INTO "main"."sponsors" (${cols}) VALUES (${vals})`);

//       if (ok) {
//         insertSuccessCount++;
//         if (isNew) { addedCount++; addedNames.push(sp.name); }
//         else if (hasChanges) { modifiedCount++; modifiedNames.push(sp.name); }
//       }
//     }

//     // Count removed (were in DB, not in extracted)
//     const extractedByName = new Map(extractedSponsors.map((s) => [s.name.toLowerCase(), s]));
//     const removedNames = existingSponsors
//       .filter((s) => !extractedByName.has(s.name.toLowerCase()))
//       .map((s) => s.name);

//     console.log(`[Scrape] Inserted ${insertSuccessCount}/${extractedSponsors.length} | added=${addedCount} modified=${modifiedCount} removed=${removedNames.length}`);

//     // Build summary
//     const summaryParts: string[] = [];
//     if (addedCount > 0) summaryParts.push(`${addedCount} added: ${addedNames.join(", ")}`);
//     if (modifiedCount > 0) summaryParts.push(`${modifiedCount} updated: ${modifiedNames.join(", ")}`);
//     if (removedNames.length > 0) summaryParts.push(`${removedNames.length} removed: ${removedNames.join(", ")}`);
//     const changesDetected = summaryParts.length > 0;
//     const summary = changesDetected ? summaryParts.join(". ") : "No changes detected.";
//     console.log(`[Scrape] Summary: ${summary}`);

//     // Save scrape log
//     await saveScrapeLog(kaman, event_id, now, changesDetected, summary, extractedSponsors.length);

//     // Fetch final sponsor list
//     console.log(`[Scrape] Fetching final sponsor list...`);
//     const updatedResult = await kaman.kdl.query({
//       lakeName: KDL_LAKEHOUSE,
//       schemaName: "main",
//       tableName: "sponsors",
//       where: `event_id = ${event_id}`,
//       orderBy: "name ASC",
//     });
//     console.log(`[Scrape] === DONE === ${(updatedResult.data || []).length} sponsors saved for event ${event_id}`);

//     return NextResponse.json({
//       sponsors: updatedResult.data || [],
//       changes: { added: addedCount, modified: modifiedCount, removed: removedNames.length },
//       summary,
//     });
//   } catch (error: any) {
//     console.error("[Scrape] === ERROR ===", {
//       message: error?.message,
//       status: error?.status,
//       statusText: error?.statusText,
//       stack: error?.stack?.substring(0, 500),
//     });
//     return NextResponse.json({ error: "Failed to scrape sponsors" }, { status: 500 });
//   }
// }


export async function POST(request: NextRequest) {
  try {
    // =====================================================
    // AUTHENTICATION
    // =====================================================
    const token = await getToken();

    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      );
    }

    // =====================================================
    // REQUEST BODY
    // =====================================================
    const { event_id } = await request.json();

    if (!event_id) {
      return NextResponse.json(
        { error: "event_id is required" },
        { status: 400 }
      );
    }

    // =====================================================
    // INITIAL SETUP
    // =====================================================
    const baseUrl =
      process.env.KAMAN_API_URL || "https://kaman.ai";

    console.log(
      `[Scrape] === START === event_id=${event_id}`
    );

    // Reuse single Kaman instance
    const kaman = getKamanClient(token);

    // =====================================================
    // FETCH EVENT
    // =====================================================
    const eventResult = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "events",
      where: `id = ${Number(event_id)}`,
    });

    // Event not found
    if (
      !eventResult.data ||
      eventResult.data.length === 0
    ) {
      return NextResponse.json(
        { error: "Event not found" },
        { status: 404 }
      );
    }

    const event = eventResult.data[0] as any;

    // Sponsor page URL
    const sponsorUrl = event.sponsors_portal_link;

    console.log(
      `[Scrape] Event="${event.name}" | URL=${sponsorUrl}`
    );

    // Validate sponsor URL
    if (!sponsorUrl) {
      return NextResponse.json(
        {
          error:
            "Event has no sponsors portal link configured",
        },
        { status: 400 }
      );
    }

    // =====================================================
    // ENSURE REQUIRED TABLES EXIST
    // =====================================================
    for (const tableName of [
      "sponsors",
      "scrape_logs",
    ]) {
      const exists = await tableExists(
        token,
        "main",
        tableName
      );

      console.log(
        `[Scrape] Table ${tableName} exists=${exists}`
      );

      // Create table if missing
      if (!exists) {
        const tableDef = TABLES.find(
          (t) => t.table_name === tableName
        );

        if (tableDef) {
          await createTable(token, tableDef);

          console.log(
            `[Scrape] Created table=${tableName}`
          );
        }
      }
    }

    // =====================================================
    // FETCH EXISTING SPONSORS
    // =====================================================
    const existingResult = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `event_id = ${Number(event_id)}`,
    });

   const existingSponsors: ExistingSponsor[] =
  Array.isArray(existingResult.data)
    ? (existingResult.data as unknown as ExistingSponsor[])
    : [];

    console.log(
      `[Scrape] Existing sponsors=${existingSponsors.length}`
    );

    // =====================================================
    // SCRAPE SPONSORS USING AI AGENT
    // =====================================================
    const extractedSponsors =
      await extractSponsorsViaAgent(
        kaman,
        sponsorUrl
      );

    console.log(
      `[Scrape] Extracted sponsors=${extractedSponsors.length}`
    );

    const now = new Date().toISOString();

    // =====================================================
    // NO SPONSORS FOUND
    // =====================================================
    if (extractedSponsors.length === 0) {
      await saveScrapeLog(
        kaman,
        event_id,
        now,
        false,
        "No sponsors found on page",
        0
      );

      return NextResponse.json({
        sponsors: existingSponsors,
        changes: {
          added: 0,
          modified: 0,
          removed: 0,
        },
      });
    }

    // =====================================================
    // PREPARE EXISTING SPONSOR MAP
    // =====================================================
    const existingByName = new Map(
      existingSponsors.map((s) => [
        s.name.toLowerCase(),
        s,
      ])
    );

    // =====================================================
    // CHANGE TRACKING
    // =====================================================
    let addedCount = 0;
    let modifiedCount = 0;

    const addedNames: string[] = [];
    const modifiedNames: string[] = [];

    // =====================================================
    // GET NEXT SPONSOR ID
    // =====================================================
    let nextId = 1;

    try {
      const lastRow = await kaman.kdl.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: "main",
        tableName: "sponsors",
        orderBy: "id DESC",
        limit: 1,
      });

      if (
        lastRow.data &&
        lastRow.data.length > 0
      ) {
        const lastId = Number(
          (lastRow.data[0] as any)?.id || 0
        );

        nextId = lastId + 1;
      }
    } catch {
      console.log(
        `[Scrape] Failed getting last sponsor ID`
      );
    }

    console.log(
      `[Scrape] Starting sponsor ID=${nextId}`
    );

    // =====================================================
    // PROCESS EACH SCRAPED SPONSOR
    // =====================================================
    let processedCount = 0;

    for (
      let i = 0;
      i < extractedSponsors.length;
      i++
    ) {
      const sp = extractedSponsors[i];

      // Find existing sponsor by name
      const existing = existingByName.get(
        sp.name.toLowerCase()
      );

      // Is this a new sponsor?
      const isNew = !existing;

      // =================================================
      // CHECK WHETHER DATA CHANGED
      // =================================================
      const hasChanges = existing
        ? (
            (sp.tier || null) !==
              (existing.tier || null) ||

            (sp.logo_url || null) !==
              (existing.logo_url || null) ||

            (sp.website_url || null) !==
              (existing.website_url || null)
          )
        : true;

      console.log(
        `[Scrape] [${i + 1}/${
          extractedSponsors.length
        }] ${isNew ? "NEW" : "EXISTING"} "${
          sp.name
        }" | changed=${hasChanges}`
      );

      // =================================================
      // NEW SPONSOR → INSERT
      // =================================================
      if (isNew) {
        console.log("========================NEW SPONSOR → INSERT========================")
        const sponsorId = nextId++;

        const cols = `
          "id",
          "event_id",
          "name",
          "logo_url",
          "tier",
          "website_url",
          "changed",
          "created_at",
          "updated_at"
        `;

        const vals = [
          sponsorId,
          event_id,
          sqlVal(sp.name),
          sqlVal(sp.logo_url || null),
          sqlVal(sp.tier || null),
          sqlVal(sp.website_url || null),
          true,
          sqlVal(now),
          sqlVal(now),
        ].join(", ");

        const insertQuery = `
          INSERT INTO "main"."sponsors"
          (${cols})
          VALUES (${vals})
        `;

        const ok = await execSQL(
          kaman,
          insertQuery
        );

        if (ok) {
          processedCount++;

          addedCount++;

          addedNames.push(sp.name);

          console.log(
            `[Scrape] Inserted NEW sponsor="${sp.name}"`
          );
        }

        continue;
      }

      // =================================================
      // EXISTING + DATA CHANGED
      // =================================================
      if (hasChanges) {
        console.log("===================change in existing sponsors data=======================")
        const updateQuery = `
          UPDATE "main"."sponsors"
          SET
            "logo_url" = ${sqlVal(
              sp.logo_url || null
            )},

            "tier" = ${sqlVal(
              sp.tier || null
            )},

            "website_url" = ${sqlVal(
              sp.website_url || null
            )},

            "changed" = true,

            "updated_at" = ${sqlVal(now)}

          WHERE
            id = ${existing.id}
            AND event_id = ${event_id}
        `;

        const ok = await execSQL(
          kaman,
          updateQuery
        );

        if (ok) {
          processedCount++;

          modifiedCount++;

          modifiedNames.push(sp.name);

          console.log(
            `[Scrape] Updated sponsor="${sp.name}" | changed=true`
          );
        }

        continue;
      }

      // =================================================
      // EXISTING + NO DATA CHANGES
      // =================================================
      if (!hasChanges) {
        console.log("======================Not changeed in data only change to false")
        // If previous changed=true
        // reset it back to false
        if (existing.changed === true) {
          const resetQuery = `
            UPDATE "main"."sponsors"
            SET
              "changed" = false,
              "updated_at" = ${sqlVal(now)}

            WHERE
              id = ${existing.id}
              AND event_id = ${event_id}
          `;

          await execSQL(kaman, resetQuery);

          console.log(
            `[Scrape] Reset changed=false for "${sp.name}"`
          );
        }

        processedCount++;
      }
    }

    // =====================================================
    // FIND REMOVED SPONSORS
    // =====================================================
    const extractedByName = new Map(
      extractedSponsors.map((s) => [
        s.name.toLowerCase(),
        s,
      ])
    );

    const removedNames = existingSponsors
      .filter(
        (s) =>
          !extractedByName.has(
            s.name.toLowerCase()
          )
      )
      .map((s) => s.name);

    // =====================================================
    // BUILD SUMMARY
    // =====================================================
    const summaryParts: string[] = [];

    if (addedCount > 0) {
      summaryParts.push(
        `${addedCount} added: ${addedNames.join(
          ", "
        )}`
      );
    }

    if (modifiedCount > 0) {
      summaryParts.push(
        `${modifiedCount} updated: ${modifiedNames.join(
          ", "
        )}`
      );
    }

    if (removedNames.length > 0) {
      summaryParts.push(
        `${removedNames.length} removed: ${removedNames.join(
          ", "
        )}`
      );
    }

    const changesDetected =
      summaryParts.length > 0;

    const summary = changesDetected
      ? summaryParts.join(". ")
      : "No changes detected.";

    console.log(`[Scrape] Summary=${summary}`);

    // =====================================================
    // SAVE SCRAPE LOG
    // =====================================================
    await saveScrapeLog(
      kaman,
      event_id,
      now,
      changesDetected,
      summary,
      extractedSponsors.length
    );

    // =====================================================
    // FETCH FINAL SPONSOR LIST
    // =====================================================
    const updatedResult = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `event_id = ${Number(event_id)}`,
      orderBy: "name ASC",
    });

    console.log(
      `[Scrape] DONE | processed=${processedCount}`
    );

    // =====================================================
    // FINAL RESPONSE
    // =====================================================
    return NextResponse.json({
      sponsors: updatedResult.data || [],

      changes: {
        added: addedCount,
        modified: modifiedCount,
        removed: removedNames.length,
      },

      summary,
    });
  } catch (error: any) {
    // =====================================================
    // ERROR HANDLING
    // =====================================================
    console.error("[Scrape] ERROR", {
      message: error?.message,
      status: error?.status,
      stack: error?.stack?.substring(0, 500),
    });

    return NextResponse.json(
      { error: "Failed to scrape sponsors" },
      { status: 500 }
    );
  }
}


/**
 * Save a scrape log entry using the given kaman instance
 */
async function saveScrapeLog(
  kaman: any,
  eventId: string | number,
  scrapedAt: string,
  changesDetected: boolean,
  summary: string,
  sponsorsFound: number,
) {
  try {
    let logId = 1;
    try {
      const lastLog = await kaman.kdl.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: "main",
        tableName: "scrape_logs",
        orderBy: "id DESC",
        limit: 1,
      });
      if (lastLog.data && lastLog.data.length > 0) {
        logId = Number((lastLog.data[0] as any)?.id || 0) + 1;
      }
    } catch { /* table may be empty */ }

    const sql = `INSERT INTO "main"."scrape_logs" ("id", "event_id", "scraped_at", "changes_detected", "summary", "sponsors_found") VALUES (${logId}, ${eventId}, ${sqlVal(scrapedAt)}, ${changesDetected}, ${sqlVal(summary)}, ${sponsorsFound})`;
    console.log(`[Scrape] Saving scrape log id=${logId}...`);
    await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);
    console.log(`[Scrape] Scrape log saved OK`);
  } catch (error: any) {
    console.error(`[Scrape] Failed to save scrape log:`, error?.message);
  }
}

/**
 * Extract sponsors using Kaman agent 347_0 with uiTools.
 * Sends the URL to the agent and uses a uiTool to receive structured sponsor data.
 * Falls back to parsing text content if the agent returns text instead of calling the tool.
 */
async function extractSponsorsViaAgent(
  kaman: any,
  url: string
): Promise<ExtractedSponsor[]> {

  console.log("\n==================================================");
  console.log("🚀 extractSponsorsViaAgent START");
  console.log("==================================================");

  console.log("[INIT] Incoming URL:", url);

  const prompt = EXTRACTION_PROMPT.replace("{URL}", url);

  console.log("[PROMPT GENERATED]");
  console.log(prompt);

  const sessionId = `scrape-${Date.now()}`;

  console.log("[SESSION ID]", sessionId);

  let extractedSponsors: ExtractedSponsor[] = [];
  console.log("[STATE] extractedSponsors initialized");

  let fullResponse = "";
  console.log("[STATE] fullResponse initialized");

  let gotToolResult = false;
  console.log("[STATE] gotToolResult initialized:", gotToolResult);

  let msgCount = 0;
  console.log("[STATE] msgCount initialized:", msgCount);

  console.log("[CONFIG] SCRAPE_EXPERT_ID:", SCRAPE_EXPERT_ID);
  console.log("[CONFIG] SPONSOR_EXTRACTION_TOOL:", SPONSOR_EXTRACTION_TOOL);

  console.log("[AGENT] Sending message to expert...");
  console.log(`[AGENT] Expert ID: ${SCRAPE_EXPERT_ID}`);
  console.log(`[AGENT] Session ID: ${sessionId}`);

  try {
    console.log("[TRY BLOCK] Entered");

    const streamPayload = {
      sessionId,
      expertId: SCRAPE_EXPERT_ID,
      input: {
        type: "text",
        text: prompt,
      },
      uiTools: [SPONSOR_EXTRACTION_TOOL],
    };

    console.log("[STREAM PAYLOAD]");
    console.log(JSON.stringify(streamPayload, null, 2));

    console.log("[STREAM] Starting stream...");

    for await (const msg of kaman.chat.sendMessage(streamPayload)) {

      console.log("\n----------------------------------------");
      console.log("[NEW MESSAGE RECEIVED]");
      console.log("----------------------------------------");

      msgCount++;

      console.log("[MESSAGE COUNT]", msgCount);

      console.log("[RAW MESSAGE]");
      console.log(JSON.stringify(msg, null, 2));

      /**
       * ============================================================
       * THOUGHTS
       * ============================================================
       */

      if (msg.thought) {
        console.log("[THOUGHT DETECTED]");
        console.log(msg.thought);
      } else {
        console.log("[THOUGHT] No thought present");
      }

      /**
       * ============================================================
       * ERRORS
       * ============================================================
       */

      if (msg.error) {
        console.error("[MESSAGE ERROR]");
        console.error(msg.error);
      } else {
        console.log("[MESSAGE ERROR] None");
      }

      /**
       * ============================================================
       * INTERRUPTS
       * ============================================================
       */

      if (msg.interrupt) {
        console.log("[INTERRUPT DETECTED]");
        console.log(JSON.stringify(msg.interrupt, null, 2));
      } else {
        console.log("[INTERRUPT] None");
      }

      /**
       * ============================================================
       * TOOL HANDLING
       * ============================================================
       */

      if (msg.tool) {

        console.log("[TOOL DETECTED]");
        console.log("[TOOL NAME]", msg.tool.toolName);
        console.log("[TOOL ID]", msg.tool.id);

        console.log("[TOOL ARGS]");
        console.log(JSON.stringify(msg.tool.args, null, 2));

        if (msg.tool.toolName === "return_sponsors") {

          console.log("[MATCHED TOOL] return_sponsors");

          gotToolResult = true;

          console.log("[STATE UPDATE] gotToolResult =", gotToolResult);

          const args = msg.tool.args;

          console.log("[ARGS]");
          console.log(args);

          const sponsors = args?.sponsors || args;

          console.log("[SPONSORS RAW]");
          console.log(sponsors);

          console.log("[TYPE OF SPONSORS]", typeof sponsors);
          console.log("[IS ARRAY]", Array.isArray(sponsors));

          if (Array.isArray(sponsors)) {

            console.log("[PROCESSING SPONSOR ARRAY]");
            console.log("[SPONSOR COUNT]", sponsors.length);

            extractedSponsors = sponsors
              .filter((item: any, index: number) => {

                console.log(`\n[FILTER] Checking sponsor index ${index}`);
                console.log(item);

                const valid =
                  item.name && typeof item.name === "string";

                console.log("[FILTER RESULT]", valid);

                return valid;
              })
              .map((item: any, index: number) => {

                console.log(`\n[MAP] Transforming sponsor index ${index}`);
                console.log(item);

                const transformed = {
                  name: item.name.trim(),
                  tier: item.tier || null,
                  logo_url: item.logo_url || null,
                  website_url: item.website_url || null,
                };

                console.log("[TRANSFORMED SPONSOR]");
                console.log(transformed);

                return transformed;
              });

            console.log("[FINAL EXTRACTED SPONSORS]");
            console.log(extractedSponsors);

            console.log(
              `[SUCCESS] Parsed ${extractedSponsors.length} sponsors`
            );

          } else {

            console.warn("[WARNING] sponsors is NOT an array");

            console.log("[SPONSORS VALUE]");
            console.log(sponsors);
          }

          /**
           * ============================================================
           * RESPOND TO TOOL
           * ============================================================
           */

          try {

            console.log("[RESPOND TOOL] Sending tool response...");

            const responsePayload = {
              success: true,
              message: `Received ${extractedSponsors.length} sponsors`,
            };

            console.log("[RESPOND PAYLOAD]");
            console.log(responsePayload);

            await kaman.chat.respondToTool(
              sessionId,
              msg.tool.id,
              responsePayload
            );

            console.log("[RESPOND TOOL SUCCESS]");

          } catch (respondError: any) {

            console.error("[RESPOND TOOL FAILED]");
            console.error(respondError);

            console.log(
              `[RESPOND TOOL FAILED MESSAGE]: ${respondError?.message}`
            );
          }

        } else {

          console.log("[UNKNOWN TOOL]");
          console.log(msg.tool.toolName);
        }

      } else {

        console.log("[TOOL] No tool in this message");
      }

      /**
       * ============================================================
       * CONTENT HANDLING
       * ============================================================
       */

      if (msg.content) {

        console.log("[CONTENT DETECTED]");

        console.log("[CONTENT LENGTH]", msg.content.length);

        console.log("[CONTENT]");
        console.log(msg.content);

        fullResponse += msg.content;

        console.log("[UPDATED fullResponse LENGTH]", fullResponse.length);

      } else {

        console.log("[CONTENT] No content present");
      }
    }

    console.log("[STREAM COMPLETED]");

  } catch (error: any) {

    console.error("\n======================================");
    console.error("[STREAM ERROR]");
    console.error("======================================");

    console.error(error);

    console.error("[ERROR MESSAGE]", error?.message);
  }

  console.log("\n==================================================");
  console.log("[FINAL SUMMARY]");
  console.log("==================================================");

  console.log("[TOTAL MESSAGES]", msgCount);
  console.log("[GOT TOOL RESULT]", gotToolResult);
  console.log("[FULL RESPONSE LENGTH]", fullResponse.length);

  /**
   * ============================================================
   * RETURN TOOL RESULT
   * ============================================================
   */

  if (gotToolResult && extractedSponsors.length > 0) {

    console.log("[RETURN] Returning extracted sponsors");

    console.log("[RETURN DATA]");
    console.log(extractedSponsors);

    return extractedSponsors;
  }

  /**
   * ============================================================
   * TOOL CALLED BUT EMPTY
   * ============================================================
   */

  if (gotToolResult) {

    console.log("[RETURN] Tool called but returned empty sponsors");

    return [];
  }

  /**
   * ============================================================
   * FALLBACK TEXT PARSING
   * ============================================================
   */

  if (fullResponse) {

    console.log("[FALLBACK] Attempting text parsing");

    console.log("[FULL RESPONSE]");
    console.log(fullResponse);

    try {

      console.log("[REGEX] Searching for JSON array...");

      const jsonMatch = fullResponse.match(/\[[\s\S]*\]/);

      console.log("[JSON MATCH]");
      console.log(jsonMatch);

      if (jsonMatch) {

        console.log("[JSON FOUND] Parsing...");

        const parsed = JSON.parse(jsonMatch[0]);

        console.log("[PARSED JSON]");
        console.log(parsed);

        console.log("[IS ARRAY]", Array.isArray(parsed));

        if (Array.isArray(parsed)) {

          const result = parsed
            .filter((item: any, index: number) => {

              console.log(`[FALLBACK FILTER] index=${index}`);
              console.log(item);

              return item.name && typeof item.name === "string";
            })
            .map((item: any, index: number) => {

              console.log(`[FALLBACK MAP] index=${index}`);
              console.log(item);

              return {
                name: item.name.trim(),
                tier: item.tier || null,
                logo_url: item.logo_url || null,
                website_url: item.website_url || null,
              };
            });

          console.log("[FALLBACK RESULT]");
          console.log(result);

          console.log(
            `[FALLBACK SUCCESS] Parsed ${result.length} sponsors`
          );

          return result;
        }
      }

      console.log("[FALLBACK] No JSON array found");

    } catch (parseError: any) {

      console.error("[FALLBACK PARSE ERROR]");
      console.error(parseError);

      console.error("[PARSE ERROR MESSAGE]", parseError?.message);
    }
  }

  console.log("[FINAL RETURN] No sponsors extracted");

  console.log("==================================================");
  console.log("🏁 extractSponsorsViaAgent END");
  console.log("==================================================\n");

  return [];
}

function detectChanges(
  existing: ExistingSponsor[],
  extracted: ExtractedSponsor[]
): {
  added: ExtractedSponsor[];
  removed: ExistingSponsor[];
  modified: { name: string; old: ExistingSponsor; new: ExtractedSponsor }[];
} {
  const existingByName = new Map(existing.map((s) => [s.name.toLowerCase(), s]));
  const extractedByName = new Map(extracted.map((s) => [s.name.toLowerCase(), s]));

  const added: ExtractedSponsor[] = [];
  const removed: ExistingSponsor[] = [];
  const modified: { name: string; old: ExistingSponsor; new: ExtractedSponsor }[] = [];

  // Find new and modified sponsors
  for (const [key, sp] of extractedByName) {
    const old = existingByName.get(key);
    if (!old) {
      added.push(sp);
    } else {
      const tierChanged = (sp.tier || null) !== (old.tier || null);
      const logoChanged = (sp.logo_url || null) !== (old.logo_url || null);
      const websiteChanged = (sp.website_url || null) !== (old.website_url || null);

      if (tierChanged || logoChanged || websiteChanged) {
        modified.push({ name: sp.name, old, new: sp });
      }
    }
  }

  // Find removed sponsors
  for (const [key, sp] of existingByName) {
    if (!extractedByName.has(key)) {
      removed.push(sp);
    }
  }

  return { added, removed, modified };
}
