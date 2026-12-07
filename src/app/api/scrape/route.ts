import { NextRequest, NextResponse } from "next/server";
import { pgCreateTable, pgDb, pgInsertRows, pgTableExists, pgUpdateRows } from "@/lib/db";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";
import { runAgentWithUiTool, type AgentUiTool } from "@/lib/kamanAgent";
import { TABLES } from "@/lib/kdl";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";
const SCRAPE_EXPERT_ID = process.env.SCRAPE_EXPERT_ID || "8ebbe405-28b4-4379-9e6a-d74b98df1cbf";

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
const SPONSOR_EXTRACTION_TOOL: AgentUiTool = {
  name: "return_sponsors",
  description:
    "Return the extracted sponsor/partner data as a structured list. Call this tool with the sponsors you found on the page.",
  inputSchema: {
    type: "object",
    required: ["sponsors"],
    properties: {
      sponsors: {
        type: "array",
        description: "Array of sponsor objects extracted from the page",
        items: {
          type: "object",
          required: ["name"],
          properties: {
            name: { type: "string", description: "Sponsor/partner company name" },
            tier: {
              type: "string",
              description:
                "Sponsorship tier (Gold, Silver, Bronze, Platinum, Diamond, Partner, etc.) or null if not specified",
            },
            logo_url: { type: "string", description: "URL to the sponsor logo image if found" },
            website_url: {
              type: "string",
              description: "URL to the sponsor website if linked on the page",
            },
          },
        },
      },
    },
  },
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
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "boolean") return val ? "true" : "false";
  if (typeof val === "number") return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

/**
 * Helper: run a KDL row write (insert/update). The v1 query-sql endpoint is
 * read-only, so writes go through the rows endpoints instead of SQL.
 */
async function execWrite(label: string, write: () => Promise<unknown>): Promise<boolean> {
  try {
    console.log(`[Scrape:WRITE] ${label}`);
    await write();
    console.log(`[Scrape:WRITE] OK`);
    return true;
  } catch (error: any) {
    console.error(`[Scrape:WRITE] FAILED:`, {
      status: error?.status,
      statusText: error?.statusText,
      message: error?.message,
    });
    return false;
  }
}

export async function POST(request: NextRequest) {
  try {
    // =====================================================
    // AUTHENTICATION
    // =====================================================
    const token = await getToken();

    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    // =====================================================
    // REQUEST BODY
    // =====================================================
    const { event_id } = await request.json();

    if (!event_id) {
      return NextResponse.json(
        { error: "event_id is required" },
        { status: 400 },
      );
    }

    // =====================================================
    // INITIAL SETUP
    // =====================================================
    const baseUrl = process.env.KAMAN_API_URL || "https://app32.kaman.ai";

    console.log(`[Scrape] === START === event_id=${event_id}`);

    // Reuse single Kaman instance
    const kaman = getKamanClient(token);


    console.log("=================Kaman Details===============");
    console.log(kaman, "=================kaman");
    console.log("=================Kaman Details===============");

    // =====================================================
    // FETCH EVENT
    // =====================================================
    const eventResult = await pgDb.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "events",
      where: `id = ${Number(event_id)}`,
    });

console.log("=================Event Details===============");
    console.log(eventResult, "=================Event Details===============");
    console.log("=================Event Details===============");
    
    // Event not found
    if (!eventResult.data || eventResult.data.length === 0) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    const event = eventResult.data[0] as any;

    // Sponsor page URL
    const sponsorUrl = event.sponsors_portal_link;

    console.log(`[Scrape] Event="${event.name}" | URL=${sponsorUrl}`);

    // Validate sponsor URL
    if (!sponsorUrl) {
      return NextResponse.json(
        {
          error: "Event has no sponsors portal link configured",
        },
        { status: 400 },
      );
    }

    // =====================================================
    // ENSURE REQUIRED TABLES EXIST
    // =====================================================
    for (const tableName of ["sponsors", "scrape_logs"]) {
      const exists = await pgTableExists(token, "main", tableName);

      console.log(`[Scrape] Table ${tableName} exists=${exists}`);

      // Create table if missing
      if (!exists) {
        const tableDef = TABLES.find((t) => t.table_name === tableName);

        if (tableDef) {
          await pgCreateTable(token, tableDef);

          console.log(`[Scrape] Created table=${tableName}`);
        }
      }
    }

    // =====================================================
    // FETCH EXISTING SPONSORS
    // =====================================================
    const existingResult = await pgDb.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `event_id = ${Number(event_id)}`,
    });

    const existingSponsors: ExistingSponsor[] = Array.isArray(
      existingResult.data,
    )
      ? (existingResult.data as unknown as ExistingSponsor[])
      : [];

    console.log(`[Scrape] Existing sponsors=${existingSponsors.length}`);

    // =====================================================
    // SCRAPE SPONSORS USING AI AGENT
    // =====================================================
    const extractedSponsors = await extractSponsorsViaAgent(token, sponsorUrl);
    //  const extractedSponsors = sponsorsData.sponsors;
    console.log(`[Scrape] Extracted sponsors=${extractedSponsors.length}`);

    const now = new Date().toISOString();

    // =====================================================
    // NO SPONSORS FOUND
    // =====================================================
    if (extractedSponsors.length === 0) {
      await saveScrapeLog(
        kaman,
        token,
        event_id,
        now,
        false,
        "No sponsors found on page",
        0,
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
      existingSponsors.map((s) => [s.name.toLowerCase(), s]),
    );
    console.log("==============existingByName Map==============");
    console.log(existingByName);
    console.log("==============existingByName Map==============");

    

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
      const lastRow = await pgDb.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: "main",
        tableName: "sponsors",
        orderBy: "id DESC",
        limit: 1,
      });

      if (lastRow.data && lastRow.data.length > 0) {
        const lastId = Number((lastRow.data[0] as any)?.id || 0);

        nextId = lastId + 1;
      }
    } catch {
      console.log(`[Scrape] Failed getting last sponsor ID`);
    }

    console.log(`[Scrape] Starting sponsor ID=${nextId}`);

    // =====================================================
    // PROCESS EACH SCRAPED SPONSOR
    // =====================================================
    let processedCount = 0;
    console.log("Extract Spondor :length", extractedSponsors.length);
    for (let i = 0; i < extractedSponsors.length; i++) {
      const sp = extractedSponsors[i];
      console.log("==================SP",sp);
      // Find existing sponsor by name
      const existing = existingByName.get(sp.name.toLowerCase());

      // Is this a new sponsor?
      const isNew = !existing;

      // =================================================
      // CHECK WHETHER DATA CHANGED
      // =================================================
      const hasChanges = existing
        ? (sp.tier || null) !== (existing.tier || null) ||
          (sp.logo_url || null) !== (existing.logo_url || null) ||
          (sp.website_url || null) !== (existing.website_url || null)
        : true;

      console.log(
        `[Scrape] [${i + 1}/${
          extractedSponsors.length
        }] ${isNew ? "NEW" : "EXISTING"} "${sp.name}" | changed=${hasChanges}`,
      );

      // =================================================
      // NEW SPONSOR → INSERT
      // =================================================
      if (isNew) {
        console.log(
          "========================NEW SPONSOR → INSERT========================",
        );
        const sponsorId = nextId++;

        const sponsorRow = {
          id: sponsorId,
          event_id,
          name: sp.name,
          logo_url: sp.logo_url || null,
          tier: sp.tier || null,
          website_url: sp.website_url || null,
          changed: false,
          created_at: now,
          updated_at: now,
        };
        console.log("================insert sponsor=======================");
        console.log(sponsorRow);
        console.log("================insert sponsor=======================");

        const ok = await execWrite(`INSERT sponsors "${sp.name}"`, () =>
          pgInsertRows(token, KDL_LAKEHOUSE, "main", "sponsors", [sponsorRow]),
        );

        if (ok) {
          processedCount++;

          addedCount++;

          addedNames.push(sp.name);

          console.log(`[Scrape] Inserted NEW sponsor="${sp.name}"`);
        }

        continue;
      }

      // =================================================
      // EXISTING + DATA CHANGED
      // =================================================
      if (hasChanges) {
        console.log(
          "===================change in existing sponsors data=======================",
        );
        const ok = await execWrite(`UPDATE sponsors "${sp.name}"`, () =>
          pgUpdateRows(
            token,
            KDL_LAKEHOUSE,
            "main",
            "sponsors",
            {
              logo_url: sp.logo_url || null,
              tier: sp.tier || null,
              website_url: sp.website_url || null,
              changed: true,
              updated_at: now,
            },
            `id = ${sqlVal(existing.id)} AND event_id = ${sqlVal(event_id)}`,
          ),
        );

        if (ok) {
          processedCount++;

          modifiedCount++;

          modifiedNames.push(sp.name);

          console.log(`[Scrape] Updated sponsor="${sp.name}" | changed=true`);
        }

        continue;
      }

      // =================================================
      // EXISTING + NO DATA CHANGES
      // =================================================
      if (!hasChanges) {
        console.log(
          "======================Not changeed in data only change to false",
        );
        // If previous changed=true
        // reset it back to false
        if (existing.changed === true) {
          await execWrite(`RESET changed sponsors "${sp.name}"`, () =>
            pgUpdateRows(
              token,
              KDL_LAKEHOUSE,
              "main",
              "sponsors",
              { changed: false, updated_at: now },
              `id = ${sqlVal(existing.id)} AND event_id = ${sqlVal(event_id)}`,
            ),
          );

          console.log(`[Scrape] Reset changed=false for "${sp.name}"`);
        }

        processedCount++;
      }
    }

    // =====================================================
    // FIND REMOVED SPONSORS
    // =====================================================
    const extractedByName = new Map(
      extractedSponsors.map((s) => [s.name.toLowerCase(), s]),
    );

    const removedNames = existingSponsors
      .filter((s) => !extractedByName.has(s.name.toLowerCase()))
      .map((s) => s.name);

    // =====================================================
    // BUILD SUMMARY
    // =====================================================
    const summaryParts: string[] = [];

    if (addedCount > 0) {
      summaryParts.push(`${addedCount} added: ${addedNames.join(", ")}`);
    }

    if (modifiedCount > 0) {
      summaryParts.push(
        `${modifiedCount} updated: ${modifiedNames.join(", ")}`,
      );
    }

    if (removedNames.length > 0) {
      summaryParts.push(
        `${removedNames.length} removed: ${removedNames.join(", ")}`,
      );
    }

    const changesDetected = summaryParts.length > 0;

    const summary = changesDetected
      ? summaryParts.join(". ")
      : "No changes detected.";

    console.log(`[Scrape] Summary=${summary}`);

    // =====================================================
    // SAVE SCRAPE LOG
    // =====================================================
    await saveScrapeLog(
      kaman,
      token,
      event_id,
      now,
      changesDetected,
      summary,
      extractedSponsors.length,
    );

    // =====================================================
    // FETCH FINAL SPONSOR LIST
    // =====================================================
    const updatedResult = await pgDb.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `event_id = ${Number(event_id)}`,
      orderBy: "name ASC",
    });

    console.log(`[Scrape] DONE | processed=${processedCount}`);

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
      { status: 500 },
    );
  }
}

/**
 * Save a scrape log entry using the given kaman instance
 */
async function saveScrapeLog(
  kaman: any,
  token: string | undefined,
  eventId: string | number,
  scrapedAt: string,
  changesDetected: boolean,
  summary: string,
  sponsorsFound: number,
) {
  try {
    let logId = 1;
    try {
      const lastLog = await pgDb.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: "main",
        tableName: "scrape_logs",
        orderBy: "id DESC",
        limit: 1,
      });
      if (lastLog.data && lastLog.data.length > 0) {
        logId = Number((lastLog.data[0] as any)?.id || 0) + 1;
      }
    } catch {
      /* table may be empty */
    }

    console.log(`[Scrape] Saving scrape log id=${logId}...`);
    await pgInsertRows(token, KDL_LAKEHOUSE, "main", "scrape_logs", [
      {
        id: logId,
        event_id: Number(eventId),
        scraped_at: scrapedAt,
        changes_detected: changesDetected,
        summary,
        sponsors_found: sponsorsFound,
      },
    ]);
    console.log(`[Scrape] Scrape log saved OK`);
  } catch (error: any) {
    console.error(`[Scrape] Failed to save scrape log:`, error?.message);
  }
}

/**
 * Extract sponsors using the Kaman scraping agent.
 * Sends the URL to the agent and receives structured sponsor data through
 * the return_sponsors uiTool.
 */
async function extractSponsorsViaAgent(
  token: string | null | undefined,
  url: string,
): Promise<ExtractedSponsor[]> {
  console.log(`[Scrape:Agent] START | agent=${SCRAPE_EXPERT_ID} | url=${url}`);

  try {
    const { toolArgs, text } = await runAgentWithUiTool<{ sponsors?: unknown }>({
      token,
      agentId: SCRAPE_EXPERT_ID,
      prompt: EXTRACTION_PROMPT.replace("{URL}", url),
      uiTool: SPONSOR_EXTRACTION_TOOL,
      sessionName: `scrape-${Date.now()}`,
      toolResultMessage: (args) =>
        `Received ${Array.isArray(args?.sponsors) ? args.sponsors.length : 0} sponsors`,
      label: "[Scrape:Agent]",
    });

    const sponsors = toolArgs?.sponsors;
    if (!Array.isArray(sponsors)) {
      console.warn(
        `[Scrape:Agent] return_sponsors was not called with a sponsors array. Agent said: ${text.slice(0, 500)}`,
      );
      return [];
    }

    const extracted: ExtractedSponsor[] = sponsors
      .filter((item: any) => item?.name && typeof item.name === "string")
      .map((item: any) => ({
        name: item.name.trim(),
        tier: item.tier || null,
        logo_url: item.logo_url || null,
        website_url: item.website_url || null,
      }));

    console.log(`[Scrape:Agent] Parsed ${extracted.length} sponsors`, extracted);
    return extracted;
  } catch (error: any) {
    console.error(`[Scrape:Agent] Failed:`, error?.message);
    return [];
  }
}
