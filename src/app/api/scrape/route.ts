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
const SCRAPE_EXPERT_ID = process.env.SCRAPE_EXPERT_ID || "1031_0";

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

export async function POST(request: NextRequest) {
  try {
    const token = await getToken();
    if (!token) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const { event_id } = await request.json();
    if (!event_id) {
      return NextResponse.json({ error: "event_id is required" }, { status: 400 });
    }

    const baseUrl = process.env.KAMAN_API_URL || 'https://kaman.in';
    console.log(`[Scrape] === START === event_id=${event_id} | lakehouse=${KDL_LAKEHOUSE} | baseUrl=${baseUrl} | token=${token.substring(0, 8)}...`);

    // Single kaman instance for ALL operations (avoids creating multiple clients)
    const kaman = getKamanClient(token);

    // Fetch the event
    console.log(`[Scrape] Fetching event ${event_id}...`);
    const eventResult = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "events",
      where: `id = ${event_id}`,
    });

    if (!eventResult.data || eventResult.data.length === 0) {
      console.log(`[Scrape] Event ${event_id} not found`);
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

    const event = eventResult.data[0] as any;
    const sponsorUrl = event.sponsors_portal_link;
    console.log(`[Scrape] Event: "${event.name}" | portal: ${sponsorUrl}`);

    if (!sponsorUrl) {
      return NextResponse.json({ error: "Event has no sponsors portal link configured" }, { status: 400 });
    }

    // Ensure tables exist
    for (const tableName of ["sponsors", "scrape_logs"]) {
      const exists = await tableExists(token, "main", tableName);
      console.log(`[Scrape] Table ${tableName} exists: ${exists}`);
      if (!exists) {
        const tableDef = TABLES.find((t) => t.table_name === tableName);
        if (tableDef) {
          await createTable(token, tableDef);
          console.log(`[Scrape] Created table: ${tableName}`);
        }
      }
    }

    // Fetch existing sponsors for this event
    console.log(`[Scrape] Fetching existing sponsors for event ${event_id}...`);
    const existingResult = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `event_id = ${event_id}`,
    });
    const existingSponsors: ExistingSponsor[] = (existingResult.data || []) as any[];
    console.log(`[Scrape] Found ${existingSponsors.length} existing sponsors`);

    // Extract sponsors using Kaman agent
    console.log(`[Scrape] Starting agent extraction via expert ${SCRAPE_EXPERT_ID}...`);
    const extractedSponsors = await extractSponsorsViaAgent(kaman, sponsorUrl);
    console.log(`[Scrape] Agent extracted ${extractedSponsors.length} sponsors: ${extractedSponsors.map(s => s.name).join(', ') || 'none'}`);

    const now = new Date().toISOString();

    if (extractedSponsors.length === 0) {
      console.log(`[Scrape] No sponsors extracted — saving scrape log only`);
      await saveScrapeLog(kaman, event_id, now, false, "No sponsors found on the page.", 0);
      return NextResponse.json({
        sponsors: existingSponsors,
        changes: { added: 0, modified: 0, removed: 0 },
      });
    }

    // === SAVE SPONSORS: Delete old + Insert fresh (single kaman instance) ===
    // This is more reliable than individual upserts which each create new connections
    const existingByName = new Map(existingSponsors.map((s) => [s.name.toLowerCase(), s]));
    let addedCount = 0;
    let modifiedCount = 0;
    const addedNames: string[] = [];
    const modifiedNames: string[] = [];

    // Step 1: Delete all existing sponsors for this event
    if (existingSponsors.length > 0) {
      console.log(`[Scrape] Deleting ${existingSponsors.length} existing sponsors for event ${event_id}...`);
      await execSQL(kaman, `DELETE FROM "main"."sponsors" WHERE event_id = ${event_id}`);
    }

    // Step 2: Get next ID base
    let nextId = 1;
    try {
      const lastRow = await kaman.kdl.query({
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
      console.log(`[Scrape] Could not get last sponsor ID, starting at 1`);
    }
    console.log(`[Scrape] Starting sponsor ID: ${nextId}`);

    // Step 3: Insert all extracted sponsors one by one (reusing single kaman instance)
    let insertSuccessCount = 0;
    for (let i = 0; i < extractedSponsors.length; i++) {
      const sp = extractedSponsors[i];
      const existing = existingByName.get(sp.name.toLowerCase());
      const isNew = !existing;
      const hasChanges = existing ? (
        (sp.tier || null) !== (existing.tier || null) ||
        (sp.logo_url || null) !== (existing.logo_url || null) ||
        (sp.website_url || null) !== (existing.website_url || null)
      ) : true;

      const sponsorId = nextId++;
      const cols = `"id", "event_id", "name", "logo_url", "tier", "website_url", "changed", "created_at", "updated_at"`;
      const vals = [
        sponsorId,
        event_id,
        sqlVal(sp.name),
        sqlVal(sp.logo_url || null),
        sqlVal(sp.tier || null),
        sqlVal(sp.website_url || null),
        hasChanges,
        sqlVal(existing?.created_at || now),
        sqlVal(now),
      ].join(', ');

      console.log(`[Scrape] [${i + 1}/${extractedSponsors.length}] ${isNew ? 'NEW' : 'EXISTING'} "${sp.name}" (changed=${hasChanges})`);
      const ok = await execSQL(kaman, `INSERT INTO "main"."sponsors" (${cols}) VALUES (${vals})`);

      if (ok) {
        insertSuccessCount++;
        if (isNew) { addedCount++; addedNames.push(sp.name); }
        else if (hasChanges) { modifiedCount++; modifiedNames.push(sp.name); }
      }
    }

    // Count removed (were in DB, not in extracted)
    const extractedByName = new Map(extractedSponsors.map((s) => [s.name.toLowerCase(), s]));
    const removedNames = existingSponsors
      .filter((s) => !extractedByName.has(s.name.toLowerCase()))
      .map((s) => s.name);

    console.log(`[Scrape] Inserted ${insertSuccessCount}/${extractedSponsors.length} | added=${addedCount} modified=${modifiedCount} removed=${removedNames.length}`);

    // Build summary
    const summaryParts: string[] = [];
    if (addedCount > 0) summaryParts.push(`${addedCount} added: ${addedNames.join(", ")}`);
    if (modifiedCount > 0) summaryParts.push(`${modifiedCount} updated: ${modifiedNames.join(", ")}`);
    if (removedNames.length > 0) summaryParts.push(`${removedNames.length} removed: ${removedNames.join(", ")}`);
    const changesDetected = summaryParts.length > 0;
    const summary = changesDetected ? summaryParts.join(". ") : "No changes detected.";
    console.log(`[Scrape] Summary: ${summary}`);

    // Save scrape log
    await saveScrapeLog(kaman, event_id, now, changesDetected, summary, extractedSponsors.length);

    // Fetch final sponsor list
    console.log(`[Scrape] Fetching final sponsor list...`);
    const updatedResult = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      where: `event_id = ${event_id}`,
      orderBy: "name ASC",
    });
    console.log(`[Scrape] === DONE === ${(updatedResult.data || []).length} sponsors saved for event ${event_id}`);

    return NextResponse.json({
      sponsors: updatedResult.data || [],
      changes: { added: addedCount, modified: modifiedCount, removed: removedNames.length },
      summary,
    });
  } catch (error: any) {
    console.error("[Scrape] === ERROR ===", {
      message: error?.message,
      status: error?.status,
      statusText: error?.statusText,
      stack: error?.stack?.substring(0, 500),
    });
    return NextResponse.json({ error: "Failed to scrape sponsors" }, { status: 500 });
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
  const prompt = EXTRACTION_PROMPT.replace("{URL}", url);
  const sessionId = `scrape-${Date.now()}`;

  let extractedSponsors: ExtractedSponsor[] = [];
  let fullResponse = "";
  let gotToolResult = false;
  let msgCount = 0;

  console.log(`[Scrape:Agent] Sending to expert ${SCRAPE_EXPERT_ID} | sessionId=${sessionId}`);
  console.log(`[Scrape:Agent] Prompt: ${prompt.substring(0, 150)}...`);

  try {
    console.log("======================extractSponsorsViaAgent============================");
    
    console.log("Start extracting sponsors");
    console.log("SCRAPE_EXPERT_ID",SCRAPE_EXPERT_ID);
    console.log("SPONSOR_EXTRACTION_TOOL",SPONSOR_EXTRACTION_TOOL);
    
    
    console.log("======================extractSponsorsViaAgent============================");
    for await (const msg of kaman.chat.sendMessage({
      sessionId,
      expertId: SCRAPE_EXPERT_ID,
      input: { type: "text", text: prompt },
      uiTools: [SPONSOR_EXTRACTION_TOOL],
    })) {
      msgCount++;

      // Log every message type we receive
      if (msg.thought) {
        console.log(`[Scrape:Agent] msg#${msgCount} thought: ${String(msg.thought).substring(0, 100)}...`);
      }
      if (msg.error) {
        console.error(`[Scrape:Agent] msg#${msgCount} ERROR: ${msg.error}`);
      }
      if (msg.interrupt) {
        console.log(`[Scrape:Agent] msg#${msgCount} interrupt:`, JSON.stringify(msg.interrupt).substring(0, 200));
      }

      // Handle uiTool call from the agent
      if (msg.tool) {
        console.log(`[Scrape:Agent] msg#${msgCount} TOOL CALL: ${msg.tool.toolName} | id=${msg.tool.id}`);
        console.log(`[Scrape:Agent] Tool args: ${JSON.stringify(msg.tool.args).substring(0, 500)}`);

        if (msg.tool.toolName === "return_sponsors") {
          gotToolResult = true;
          const args = msg.tool.args;
          const sponsors = args?.sponsors || args;

          if (Array.isArray(sponsors)) {
            extractedSponsors = sponsors
              .filter((item: any) => item.name && typeof item.name === "string")
              .map((item: any) => ({
                name: item.name.trim(),
                tier: item.tier || null,
                logo_url: item.logo_url || null,
                website_url: item.website_url || null,
              }));
            console.log(`[Scrape:Agent] Parsed ${extractedSponsors.length} sponsors from tool args`);
          } else {
            console.warn(`[Scrape:Agent] Tool args.sponsors is not an array:`, typeof sponsors, JSON.stringify(sponsors).substring(0, 200));
          }

          // Respond to the tool call
          try {
            console.log(`[Scrape:Agent] Responding to tool ${msg.tool.id}...`);
            await kaman.chat.respondToTool(sessionId, msg.tool.id, {
              success: true,
              message: `Received ${extractedSponsors.length} sponsors`,
            });
            console.log(`[Scrape:Agent] respondToTool OK`);
          } catch (respondError: any) {
            console.log(`[Scrape:Agent] respondToTool failed (non-critical): ${respondError?.message}`);
          }
        } else {
          console.log(`[Scrape:Agent] Unknown tool: ${msg.tool.toolName}, ignoring`);
        }
      }

      // Collect text content as fallback
      if (msg.content) {
        fullResponse += msg.content;
        if (msgCount <= 3 || msg.content.length > 50) {
          console.log(`[Scrape:Agent] msg#${msgCount} content (${msg.content.length} chars): ${msg.content.substring(0, 100)}...`);
        }
      }
    }
  } catch (error: any) {
    console.error(`[Scrape:Agent] Stream error after ${msgCount} messages:`, error?.message || error);
  }

  console.log(`[Scrape:Agent] Stream ended. ${msgCount} messages total | gotToolResult=${gotToolResult} | textLen=${fullResponse.length}`);

  // If we got structured data from the tool, use it
  if (gotToolResult && extractedSponsors.length > 0) {
    console.log(`[Scrape:Agent] Returning ${extractedSponsors.length} sponsors via uiTool`);
    return extractedSponsors;
  }

  // Also accept tool result with 0 sponsors (agent found the page but no sponsors)
  if (gotToolResult) {
    console.log(`[Scrape:Agent] Tool was called but returned 0 sponsors`);
    return [];
  }

  // Fallback: try to parse JSON from the text response
  if (fullResponse) {
    console.log(`[Scrape:Agent] No uiTool result, falling back to text parsing (${fullResponse.length} chars)`);
    console.log(`[Scrape:Agent] Raw text (first 500): ${fullResponse.substring(0, 500)}`);
    try {
      const jsonMatch = fullResponse.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed)) {
          const result = parsed
            .filter((item: any) => item.name && typeof item.name === "string")
            .map((item: any) => ({
              name: item.name.trim(),
              tier: item.tier || null,
              logo_url: item.logo_url || null,
              website_url: item.website_url || null,
            }));
          console.log(`[Scrape:Agent] Parsed ${result.length} sponsors from text fallback`);
          return result;
        }
      }
      console.log(`[Scrape:Agent] No JSON array found in text response`);
    } catch (parseError: any) {
      console.error(`[Scrape:Agent] JSON parse failed: ${parseError?.message}`);
    }
  }

  console.log("[Scrape:Agent] No sponsors extracted from any method");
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
