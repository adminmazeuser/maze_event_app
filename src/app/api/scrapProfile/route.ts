import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";
import type { UITool, Field } from "@yoctotta/kaman-connector";
import { createTable, getLastInsertedRow, tableExists, TABLES } from "@/lib/kdl";

// =====================================================
// CONFIG
// =====================================================
const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";
const PROFILE_SCRAPE_EXPERT_ID =
  process.env.SCRAPE_SPONSOR_PROFILE_ID || "942_0";

// =====================================================
// TYPES
// =====================================================
interface SponsorRow {
  id: number;
  name: string;
  website_url: string | null;
}

interface ExistingProfileRow {
  id: number;
  sponsor_id: number;
  linkdin_url: string | null;
  email: string | null;
  contact_number: string | null;
  website_url: string | null;
}

interface ExtractedProfile {
  linkedin_url: string | null;
  email: string | null;
  contact_number: string | null;
}

interface SponsorSummary {
  sponsor_id: number;
  name: string;
}

interface FailedSummary {
  sponsor_id: number;
  name: string;
  reason: string;
}

interface ScrapeProfileResponse {
  processed: number;
  skipped: number;
  inserted: number;
  updated: number;
  failed: number;
  details: {
    skipped_sponsors: string[];
    inserted_sponsors: SponsorSummary[];
    updated_sponsors: SponsorSummary[];
    failed_sponsors: FailedSummary[];
  };
}

// =====================================================
// NORMALIZATION / VALIDATION / COMPARISON HELPERS
// =====================================================

/**
 * Trim a string, treat empty / "null" / "undefined" as null.
 * Used for both write-side normalization and comparisons.
 */
function normalizeStr(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t) return null;
  const lower = t.toLowerCase();
  if (lower === "null" || lower === "undefined") return null;
  return t;
}

/**
 * Case-insensitive comparison key for a normalized string.
 * Used only for change-detection (the stored value keeps original casing).
 */
function compareKey(v: string | null): string {
  return v == null ? "" : v.toLowerCase();
}

/**
 * validData: at least one of linkedin_url / email / contact_number must
 * be present. If all three are null → skip insert/update.
 */
function hasValidData(p: ExtractedProfile): boolean {
  return !!(p.linkedin_url || p.email || p.contact_number);
}

/**
 * Profile-shape used for comparisons (4 fields per spec).
 */
interface ProfileFields {
  linkedin_url: string | null;
  email: string | null;
  contact_number: string | null;
  website_url: string | null;
}

/**
 * Reusable comparison helper — true if any of the 4 tracked fields
 * differ between existing row and the candidate values (after trim +
 * case-insensitive normalization).
 */
function profilesDiffer(a: ProfileFields, b: ProfileFields): boolean {
  return (
    compareKey(a.linkedin_url) !== compareKey(b.linkedin_url) ||
    compareKey(a.email) !== compareKey(b.email) ||
    compareKey(a.contact_number) !== compareKey(b.contact_number) ||
    compareKey(a.website_url) !== compareKey(b.website_url)
  );
}

function countProfileFields(row: ExistingProfileRow): number {
  return [
    row.linkdin_url,
    row.email,
    row.contact_number,
    row.website_url,
  ].filter((value) => !!normalizeStr(value)).length;
}

/**
 * Build the candidate row to write. Strategy: prefer existing non-null
 * values (don't wipe real data with a null scrape), and fall back to
 * scraped values for fields that are currently null. website_url preserves
 * the existing value if the sponsor row does not provide one.
 */
function buildCandidateProfile(
  existing: ExistingProfileRow | undefined,
  scraped: ExtractedProfile,
  sponsorWebsiteUrl: string | null,
): ProfileFields {
  return {
    linkedin_url:
      normalizeStr(existing?.linkdin_url) ?? normalizeStr(scraped.linkedin_url),
    email: normalizeStr(existing?.email) ?? normalizeStr(scraped.email),
    contact_number:
      normalizeStr(existing?.contact_number) ??
      normalizeStr(scraped.contact_number),
    website_url:
      normalizeStr(existing?.website_url) ?? normalizeStr(sponsorWebsiteUrl),
  };
}

// =====================================================
// AGENT TOOL / PROMPT
// =====================================================
const PROFILE_EXTRACTION_TOOL: UITool = {
  name: "return_profile",
  description:
    "Return the extracted sponsor profile/contact data as a structured object. Call this tool with whatever fields you found (use null/empty for anything you could not find).",
  inputFields: [
    {
      name: "linkedin_url",
      description:
        "Official LinkedIn company or profile URL for the sponsor (or null if not found)",
      type: "string",
      required: false,
    },
    {
      name: "email",
      description:
        "Public contact email for the sponsor (or null if not found)",
      type: "string",
      required: false,
    },
    {
      name: "contact_number",
      description:
        "Public contact phone number for the sponsor (or null if not found)",
      type: "string",
      required: false,
    },
  ] as Field[],
  outputFields: [
    {
      name: "success",
      description: "Whether the profile was received successfully",
      type: "boolean",
      required: true,
    },
    {
      name: "message",
      description: "Status message",
      type: "string",
      required: true,
    },
  ] as Field[],
};

const PROFILE_EXTRACTION_PROMPT = `Find the public profile / contact details for the sponsor below.

Sponsor name: {NAME}
Source: {SOURCE}
Source type: {SOURCE_TYPE}

INSTRUCTIONS:
- You are an automated system with NO human in the loop. Do NOT ask questions or wait for confirmation.
- If "Source type" is "website", treat the URL as the sponsor's official site and inspect Contact / About / Footer pages.
- If "Source type" is "name", search the web for the sponsor's official website / LinkedIn company page using the name.
- Extract: official LinkedIn URL, public contact email, public contact phone number.
- If extraction is incomplete or blocked, you may fall back to Jina AI: https://r.jina.ai/<url>
- Do NOT retry excessively. If the page fails to load after 4 attempts, stop and return null fields.
- Always call return_profile exactly once. Use null for any field you cannot confidently find.`;

// =====================================================
// SQL HELPERS
// =====================================================

/**
 * Format a value for inline SQL with proper single-quote escaping.
 */
function sqlVal(val: unknown): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "boolean") return val ? "true" : "false";
  if (typeof val === "number") return String(val);
  const s = String(val);
  if (s.length === 0) return "NULL";
  return `'${s.replace(/'/g, "''")}'`;
}

/**
 * Run SQL via the shared Kaman instance.
 */
async function execSQL(kaman: any, sql: string): Promise<boolean> {
  try {
    console.log(`[ProfileScrape:SQL] ${sql.substring(0, 300)}`);
    await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);
    console.log(`[ProfileScrape:SQL] OK`);
    return true;
  } catch (error: any) {
    console.error(`[ProfileScrape:SQL] FAILED`, {
      status: error?.status,
      statusText: error?.statusText,
      message: error?.message,
    });
    return false;
  }
}

// =====================================================
// AGENT EXTRACTOR
// =====================================================

/**
 * Send a sponsor (website URL or fallback name) to the Kaman agent
 * and extract { linkedin_url, email, contact_number } via uiTool.
 */
async function extractProfileViaAgent(
  kaman: any,
  sponsorName: string,
  websiteUrl: string | null,
): Promise<ExtractedProfile> {
  const sourceType = websiteUrl ? "website" : "name";
  const source = websiteUrl || sponsorName;

  const prompt = PROFILE_EXTRACTION_PROMPT.replace("{NAME}", sponsorName)
    .replace("{SOURCE}", source)
    .replace("{SOURCE_TYPE}", sourceType);

  const sessionId = `scrape-profile-${Date.now()}-${Math.floor(
    Math.random() * 10000,
  )}`;

  console.log(
    `[ProfileScrape] Agent call | sponsor="${sponsorName}" | source_type=${sourceType} | source=${source} | session=${sessionId}`,
  );

  let profile: ExtractedProfile = {
    linkedin_url: null,
    email: null,
    contact_number: null,
  };
  let gotToolResult = false;
  let fullResponse = "";

  try {
    const streamPayload = {
      sessionId,
      expertId: PROFILE_SCRAPE_EXPERT_ID,
      input: { type: "text", text: prompt },
      uiTools: [PROFILE_EXTRACTION_TOOL],
    };

    let msgCount = 0;
    for await (const msg of kaman.chat.sendMessage(streamPayload)) {
      msgCount++;
      console.log(
        `[ProfileScrape] msg #${msgCount} | hasThought=${!!msg.thought} hasTool=${!!msg.tool} hasContent=${!!msg.content} hasError=${!!msg.error}`,
      );
      if (msg.thought) console.log(`[ProfileScrape] thought:`, msg.thought);
      if (msg.content) {
        console.log(`[ProfileScrape] content:`, msg.content);
        fullResponse += msg.content;
      }
      if (msg.interrupt) console.log(`[ProfileScrape] interrupt:`, msg.interrupt);

      if (msg.error) {
        console.error(`[ProfileScrape] Stream error`, msg.error);
      }

      if (msg.tool && msg.tool.toolName === "return_profile") {
        gotToolResult = true;
        const args = msg.tool.args || {};

        profile = {
          linkedin_url: normalizeStr(args.linkedin_url),
          email: normalizeStr(args.email),
          contact_number: normalizeStr(args.contact_number),
        };

        console.log(
          `[ProfileScrape] Tool result | sponsor="${sponsorName}"`,
          profile,
        );

        try {
          await kaman.chat.respondToTool(sessionId, msg.tool.id, {
            success: true,
            message: "Profile received",
          });
        } catch (respondError: any) {
          console.error(
            `[ProfileScrape] respondToTool failed`,
            respondError?.message,
          );
        }
      }
    }

    console.log(
      `[ProfileScrape] Agent stream completed for sponsor="${sponsorName}" after ${msgCount} messages`,
    );
  } catch (error: any) {
    console.error(
      `[ProfileScrape] Agent stream failed for sponsor="${sponsorName}"`,
      error?.message,
    );
  }

  if (!gotToolResult && fullResponse) {
    console.warn(
      `[ProfileScrape] Agent returned content without tool for sponsor="${sponsorName}"`,
    );
    console.log(`[ProfileScrape] content fallback:`, fullResponse);
    try {
      const jsonMatch = fullResponse.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        profile = {
          linkedin_url: normalizeStr(parsed.linkedin_url),
          email: normalizeStr(parsed.email),
          contact_number: normalizeStr(parsed.contact_number),
        };
        console.log(
          `[ProfileScrape] Parsed fallback profile content for sponsor="${sponsorName}"`,
          profile,
        );
      }
    } catch (parseError: any) {
      console.error(
        `[ProfileScrape] Fallback parse failed for sponsor="${sponsorName}"`,
        parseError?.message,
      );
    }
  }

  if (!gotToolResult) {
    console.warn(
      `[ProfileScrape] No tool result for sponsor="${sponsorName}"`,
    );
  }

  console.log(
    `[ProfileScrape] extractProfileViaAgent stopped for sponsor="${sponsorName}" | gotToolResult=${gotToolResult}`,
  );

  return profile;
}

// =====================================================
// WRITE HELPERS — INSERT / UPDATE
// =====================================================

/**
 * INSERT a fresh row into main.sponsor_profile. Caller MUST guarantee
 * sponsor_id has no existing row (via the prefetched map).
 */
async function insertSponsorProfile(
  kaman: any,
  profileId: number,
  sponsorId: number,
  fields: ProfileFields,
  now: string,
): Promise<boolean> {
  console.log("=============insertSponsorProfile===============")
  console.log("profileId",profileId)
  console.log("sponsorId",sponsorId)
  console.log("fields",fields)
  console.log("=============insertSponsorProfile===============")


  const cols = `"id", "sponsor_id", "linkdin_url", "email", "website_url", "contact_number", "created_at", "updated_at"`;
  const vals = [
    profileId,
    sponsorId,
    sqlVal(fields.linkedin_url),
    sqlVal(fields.email),
    sqlVal(fields.website_url),
    sqlVal(fields.contact_number),
    sqlVal(now),
    sqlVal(now),
  ].join(", ");
  const sql = `INSERT INTO "main"."sponsor_profile" (${cols}) VALUES (${vals})`;
  return execSQL(kaman, sql);
}

/**
 * UPDATE the existing row (by primary-key id) with new field values
 * and bump updated_at.
 */
async function updateSponsorProfile(
  kaman: any,
  rowId: number,
  fields: ProfileFields,
  now: string,
): Promise<boolean> {
  const sql = `
    UPDATE "main"."sponsor_profile"
    SET
      "linkdin_url"    = ${sqlVal(fields.linkedin_url)},
      "email"          = ${sqlVal(fields.email)},
      "website_url"    = ${sqlVal(fields.website_url)},
      "contact_number" = ${sqlVal(fields.contact_number)},
      "updated_at"     = ${sqlVal(now)}
    WHERE "id" = ${rowId}
  `;
  return execSQL(kaman, sql);
}

// =====================================================
// ROUTE: POST /api/scrapProfile
// =====================================================
export async function POST(_request: NextRequest) {
  try {
    // -----------------------------------------------
    // QUERY PARAMS
    // -----------------------------------------------
    const { searchParams } = new URL(_request.url);
    const sponsorIdParam = searchParams.get("sponsor_id");

    // -----------------------------------------------
    // AUTH
    // -----------------------------------------------
    const token = await getToken();
    if (!token) {
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }

    console.log(
      `[ProfileScrape] === START === lakehouse=${KDL_LAKEHOUSE} | expert=${PROFILE_SCRAPE_EXPERT_ID} | sponsor_id=${sponsorIdParam || 'all'}`,
    );

    const kaman = getKamanClient(token);

    // -----------------------------------------------
    // ENSURE REQUIRED TABLES EXIST
    // -----------------------------------------------
    for (const tableName of ["sponsors", "sponsor_profile"]) {
      const exists = await tableExists(token, "main", tableName);
      console.log(`[ProfileScrape] Table ${tableName} exists=${exists}`);
      if (!exists) {
        const tableDef = TABLES.find((t) => t.table_name === tableName);
        if (tableDef) {
          await createTable(token, tableDef);
          console.log(`[ProfileScrape] Created table=${tableName}`);
        }
      }
    }

    // -----------------------------------------------
    // FETCH SPONSORS (single query) and DEDUPE BY id
    // -----------------------------------------------
    console.log(`[ProfileScrape] Fetching sponsors...`);
    const sponsorsQuery: any = {
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      columns: ["id", "name", "website_url"],
    };
    if (sponsorIdParam) {
      sponsorsQuery.where = `id = ${sponsorIdParam}`;
    }
    const sponsorsResult = await kaman.kdl.query(sponsorsQuery);

    const rawSponsors: SponsorRow[] = Array.isArray(sponsorsResult.data)
      ? (sponsorsResult.data as unknown as SponsorRow[])
      : [];
    console.log(`[ProfileScrape] Fetched sponsors=${rawSponsors.length}`);

    const uniqueSponsorsMap = new Map<number, SponsorRow>();
    for (const s of rawSponsors) {
      if (!s || s.id == null || !s.name) continue;
      const id = Number(s.id);
      if (Number.isNaN(id)) continue;
      if (!uniqueSponsorsMap.has(id)) {
        uniqueSponsorsMap.set(id, {
          id,
          name: String(s.name).trim(),
          website_url: normalizeStr(s.website_url),
        });
      }
    }
    const uniqueSponsors = Array.from(uniqueSponsorsMap.values());
    console.log(
      `[ProfileScrape] Unique sponsors=${uniqueSponsors.length}`,
    );

    // -----------------------------------------------
    // FETCH EXISTING sponsor_profile ROWS (single query)
    // → Map<sponsor_id, ExistingProfileRow> to avoid N+1 lookups.
    // → If duplicates already exist for one sponsor_id, keep the most
    //   complete canonical row and never INSERT a second row for it.
    // -----------------------------------------------
    console.log(`[ProfileScrape] Fetching existing sponsor_profile rows...`);
    const profileResult = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsor_profile",
      columns: [
        "id",
        "sponsor_id",
        "linkdin_url",
        "email",
        "contact_number",
        "website_url",
      ],
    });

    const existingProfileRows: ExistingProfileRow[] = Array.isArray(
      profileResult.data,
    )
      ? (profileResult.data as unknown as ExistingProfileRow[])
      : [];

    const existingProfileMap = new Map<number, ExistingProfileRow>();
    for (const row of existingProfileRows) {
      const sponsorId = Number(row?.sponsor_id);
      if (Number.isNaN(sponsorId)) continue;
      const normalized: ExistingProfileRow = {
        id: Number(row.id),
        sponsor_id: sponsorId,
        linkdin_url: normalizeStr(row.linkdin_url),
        email: normalizeStr(row.email),
        contact_number: normalizeStr(row.contact_number),
        website_url: normalizeStr(row.website_url),
      };
      const prev = existingProfileMap.get(sponsorId);
      if (!prev) {
        existingProfileMap.set(sponsorId, normalized);
        continue;
      }

      const prevScore = countProfileFields(prev);
      const currentScore = countProfileFields(normalized);
      if (
        currentScore > prevScore ||
        (currentScore === prevScore && normalized.id < prev.id)
      ) {
        existingProfileMap.set(sponsorId, normalized);
      }
    }
    console.log(
      `[ProfileScrape] Existing profiles=${existingProfileMap.size} (rows fetched=${existingProfileRows.length})`,
    );

    // -----------------------------------------------
    // GET NEXT PROFILE ID for inserts
    // -----------------------------------------------
    let nextProfileId = 1;
    try {
      const lastRow = await getLastInsertedRow(
        token,
        KDL_LAKEHOUSE,
        "sponsor_profile",
        "main",
      );
      console.log("=============lastRow===============")
      console.log(lastRow)
      console.log("=============lastRow===============")

      if (lastRow && lastRow.id != null) {
        const lastId = Number(lastRow.id);
        if (Number.isFinite(lastId) && lastId >= 0) {
          nextProfileId = lastId + 1;
        }
      }
    } catch (error) {
      console.log(
        `[ProfileScrape] Failed getting last profile ID, starting at 1`,
        error,
      );
    }
    console.log(`[ProfileScrape] Starting profile ID=${nextProfileId}`);

    // -----------------------------------------------
    // PROCESS EACH SPONSOR
    // Flow per sponsor:
    //   fetch existing → call agent → validate → insert/update/skip
    // -----------------------------------------------
    let processed = 0;
    let skipped = 0;
    let inserted = 0;
    let updated = 0;
    let failed = 0;

    const skipped_sponsors: string[] = [];
    const inserted_sponsors: SponsorSummary[] = [];
    const updated_sponsors: SponsorSummary[] = [];
    const failed_sponsors: FailedSummary[] = [];

    const now = new Date().toISOString();

    for (let i = 0; i < uniqueSponsors.length; i++) {
      const sponsor = uniqueSponsors[i];
      processed++;

      console.log(
        `[ProfileScrape] [${i + 1}/${uniqueSponsors.length}] sponsor_id=${sponsor.id} name="${sponsor.name}"`,
      );

      const existing = existingProfileMap.get(sponsor.id);
      if (existing) {
        console.log(
          `[ProfileScrape] sponsor_id=${sponsor.id} already exists`,
        );
      }

      try {
        // -----------------------------------------
        // CALL AGENT FOR PROFILE EXTRACTION
        // -----------------------------------------
        const scraped = await extractProfileViaAgent(
          kaman,
          sponsor.name,
          sponsor.website_url,
        );

        // -----------------------------------------
        // VALIDATE SCRAPED DATA
        // (skip if all of linkedin_url/email/contact_number are null)
        // -----------------------------------------
        if (!hasValidData(scraped) && !existing) {
          // No new data AND nothing on file → nothing to insert.
          skipped++;
          skipped_sponsors.push(sponsor.name);
          console.log(`[ProfileScrape] No valid data found, skipping`);
          console.log(`[ProfileScrape] Moving to next sponsor`);
          continue;
        }

        // Build the candidate row (existing values take priority,
        // scraped fills gaps; website_url is always sponsor's canonical).
        const candidate = buildCandidateProfile(
          existing,
          scraped,
          sponsor.website_url,
        );

        // After merging, candidate must still satisfy validData. If the
        // merged row has NOTHING in any of the 3 contact fields, skip.
        if (
          !hasValidData({
            linkedin_url: candidate.linkedin_url,
            email: candidate.email,
            contact_number: candidate.contact_number,
          })
        ) {
          skipped++;
          skipped_sponsors.push(sponsor.name);
          console.log(`[ProfileScrape] No valid data found, skipping`);
          console.log(`[ProfileScrape] Moving to next sponsor`);
          continue;
        }

        if (existing) {
          // -------------------------------------
          // UPDATE PATH — sponsor_id already on file
          // Compare the 4 tracked fields; only write when changed.
          // -------------------------------------
          const existingFields: ProfileFields = {
            linkedin_url: existing.linkdin_url,
            email: existing.email,
            contact_number: existing.contact_number,
            website_url: existing.website_url,
          };

          if (!profilesDiffer(existingFields, candidate)) {
            skipped++;
            skipped_sponsors.push(sponsor.name);
            console.log(
              `[ProfileScrape] No changes detected, skipping update`,
            );
            console.log(`[ProfileScrape] Moving to next sponsor`);
            continue;
          }

          console.log(
            `[ProfileScrape] Changes detected, updating existing profile`,
          );
          const ok = await updateSponsorProfile(
            kaman,
            existing.id,
            candidate,
            now,
          );

          if (ok) {
            updated++;
            updated_sponsors.push({
              sponsor_id: sponsor.id,
              name: sponsor.name,
            });
            // Reflect change in-memory so any later iteration on the
            // same sponsor_id sees the latest state.
            existingProfileMap.set(sponsor.id, {
              ...existing,
              linkdin_url: candidate.linkedin_url,
              email: candidate.email,
              contact_number: candidate.contact_number,
              website_url: candidate.website_url,
            });
          } else {
            failed++;
            failed_sponsors.push({
              sponsor_id: sponsor.id,
              name: sponsor.name,
              reason: "update_failed",
            });
          }
        } else {
          // -------------------------------------
          // INSERT PATH — no existing row for this sponsor_id
          // -------------------------------------
          const profileId = nextProfileId++;
          const ok = await insertSponsorProfile(
            kaman,
            profileId,
            sponsor.id,
            candidate,
            now,
          );

          if (ok) {
            inserted++;
            inserted_sponsors.push({
              sponsor_id: sponsor.id,
              name: sponsor.name,
            });
            // Register so any subsequent reference to this sponsor_id
            // (in this run) hits the UPDATE branch, not INSERT.
            existingProfileMap.set(sponsor.id, {
              id: profileId,
              sponsor_id: sponsor.id,
              linkdin_url: candidate.linkedin_url,
              email: candidate.email,
              contact_number: candidate.contact_number,
              website_url: candidate.website_url,
            });
            console.log(`[ProfileScrape] Inserted new sponsor profile`);
          } else {
            failed++;
            failed_sponsors.push({
              sponsor_id: sponsor.id,
              name: sponsor.name,
              reason: "insert_failed",
            });
          }
        }

        console.log(`[ProfileScrape] Moving to next sponsor`);
      } catch (err: any) {
        failed++;
        failed_sponsors.push({
          sponsor_id: sponsor.id,
          name: sponsor.name,
          reason: err?.message || "unknown_error",
        });
        console.error(
          `[ProfileScrape] Failed sponsor_id=${sponsor.id}`,
          err?.message,
        );
      }
    }

    // -----------------------------------------------
    // RESPONSE SUMMARY
    // -----------------------------------------------
    const response: ScrapeProfileResponse = {
      processed,
      skipped,
      inserted,
      updated,
      failed,
      details: {
        skipped_sponsors,
        inserted_sponsors,
        updated_sponsors,
        failed_sponsors,
      },
    };

    console.log(
      `[ProfileScrape] DONE | processed=${processed} skipped=${skipped} inserted=${inserted} updated=${updated} failed=${failed}`,
    );

    return NextResponse.json(response);
  } catch (error: any) {
    console.error(`[ProfileScrape] ERROR`, {
      message: error?.message,
      status: error?.status,
      stack: error?.stack?.substring(0, 500),
    });

    return NextResponse.json(
      { error: "Failed to scrape sponsor profiles" },
      { status: 500 },
    );
  }
}
