import { NextRequest, NextResponse } from "next/server";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";
import type { UITool, Field } from "@yoctotta/kaman-connector";
import {
  createTable,
  getLastInsertedRow,
  tableExists,
  TABLES,
} from "@/lib/kdl";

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
  description: string | null;
  sponsor_name: string | null;
}

interface ExtractedProfile {
  linkedin_url: string | null;
  email: string | null;
  contact_number: string | null;
  website_url: string | null;
  description: string | null;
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
  inserted: number;
  updated: number;
  failed: number;
  details: {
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
 * Profile-shape used for comparisons (6 fields per spec).
 */
interface ProfileFields {
  linkedin_url: string | null;
  email: string | null;
  contact_number: string | null;
  website_url: string | null;
  description: string | null;
  sponsor_name: string | null;
}

function countProfileFields(row: ExistingProfileRow): number {
  return [
    row.linkdin_url,
    row.email,
    row.contact_number,
    row.website_url,
    row.description,
    row.sponsor_name,
  ].filter((value) => !!normalizeStr(value)).length;
}

/**
 * Build the candidate row to write. Strategy: prefer existing non-null
 * values (don't wipe real data with a null scrape), and fall back to
 * scraped values for fields that are currently null. website_url preserves
 * the existing value if the sponsor row does not provide one. sponsor_name
 * is always taken from the canonical sponsors.name (overwrites any stale
 * value on the profile row).
 */
function buildCandidateProfile(
  existing: ExistingProfileRow | undefined,
  scraped: ExtractedProfile,
  sponsorWebsiteUrl: string | null,
  sponsorName: string,
): ProfileFields {
  const existingProfile = {
    linkedin_url: normalizeStr(existing?.linkdin_url),
    email: normalizeStr(existing?.email),
    contact_number: normalizeStr(existing?.contact_number),
    website_url: normalizeStr(existing?.website_url),
    description: normalizeStr(existing?.description),
    sponsor_name: normalizeStr(existing?.sponsor_name),
  };

  const scrapedProfile = {
    linkedin_url: normalizeStr(scraped.linkedin_url),
    email: normalizeStr(scraped.email),
    contact_number: normalizeStr(scraped.contact_number),
    website_url: normalizeStr(scraped.website_url),
    description: normalizeStr(scraped.description),
  };

  return {
    linkedin_url: scrapedProfile.linkedin_url ?? existingProfile.linkedin_url,
    email: scrapedProfile.email ?? existingProfile.email,
    contact_number:
      scrapedProfile.contact_number ?? existingProfile.contact_number,
    website_url:
      scrapedProfile.website_url ??
      existingProfile.website_url ??
      normalizeStr(sponsorWebsiteUrl),
    description: scrapedProfile.description ?? existingProfile.description,
    sponsor_name: normalizeStr(sponsorName),
  };
}

function profileFieldsDiffer(
  existing: ExistingProfileRow,
  candidate: ProfileFields,
): boolean {
  return (
    normalizeStr(existing.linkdin_url) !== candidate.linkedin_url ||
    normalizeStr(existing.email) !== candidate.email ||
    normalizeStr(existing.contact_number) !== candidate.contact_number ||
    normalizeStr(existing.website_url) !== candidate.website_url ||
    normalizeStr(existing.description) !== candidate.description ||
    normalizeStr(existing.sponsor_name) !== candidate.sponsor_name
  );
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
    {
      name: "website_url",
      description:
        "Official company website URL for the sponsor (or null if not found)",
      type: "string",
      required: false,
    },
    {
      name: "description",
      description: "Description",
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

INSTRUCTIONS:
-You are an automated system with NO human in the loop. Do NOT ask questions or wait for confirmation.

-TASK: Extract the sponsor's public profile and contact details.

-INPUT PROVIDED:

* Sponsor name: {{sponsor_name}}
* Description: {{description}}

INSTRUCTIONS:
1.Search Google for the company using the exact sponsor name provided.
2.From search results, identify and extract:
  -Official company website URL
  -Official LinkedIn company page URL (linkedin.com/company/...)
  -Public contact email (from official site, contact pages, or trusted directories)
  -Public contact phone number (from official site, contact pages, or trusted directories)
3.EXTRACTION RULES:
  -Extract ONLY publicly visible information. Do not guess or fabricate.
  -Use null for any field you cannot confidently find.

  -Do NOT retry more than 4 times per URL. Return null whereever requested data is not found.
5.OUTPUT:
  -Always call return_profile exactly once.
  -Use null for any missing field. Do not leave fields empty.
`;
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
  existingDescription: string | null,
): Promise<ExtractedProfile> {
  console.log("============extractProfileViaAgent================");
  console.log("sponsorName", sponsorName);
  console.log("websiteUrl", websiteUrl);
  console.log("existingDescription", existingDescription);

  console.log("============extractProfileViaAgent================");

  const sourceType = websiteUrl ? "website" : "name";
  const source = websiteUrl || sponsorName;
  console.log("============extractProfileViaAgent source================");
  console.log("sourceType", sourceType);
  console.log("source", source);

  console.log("============extractProfileViaAgent source================");

  const descriptionForPrompt =
    existingDescription && existingDescription.trim()
      ? existingDescription.trim()
      : "Not available";

  const prompt = PROFILE_EXTRACTION_PROMPT.replace(
    /\{\{sponsor_name\}\}/g,
    sponsorName,
  ).replace(/\{\{description\}\}/g, descriptionForPrompt);

  console.log("==============>prompt", prompt);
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
    website_url: null,
    description: null,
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
    console.log("[STREAM PAYLOAD]");
    console.log(JSON.stringify(streamPayload, null, 2));

    console.log("[STREAM] Starting stream...");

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
      if (msg.interrupt)
        console.log(`[ProfileScrape] interrupt:`, msg.interrupt);

      if (msg.error) {
        console.error(`[ProfileScrape] Stream error`, msg.error);
      }
      if (msg.tool) {
        console.log("[TOOL DETECTED]");
        console.log("[TOOL NAME]", msg.tool.toolName);
        console.log("[TOOL ID]", msg.tool.id);

        console.log("[TOOL ARGS]");
        console.log(JSON.stringify(msg.tool.args, null, 2));
        if (msg.tool && msg.tool.toolName === "return_profile") {
          console.log("[MATCHED TOOL] return_sponsors");

          gotToolResult = true;

          console.log("[STATE UPDATE] gotToolResult =", gotToolResult);

          const args = msg.tool.args || {};
          console.log("[ARGS]");
          console.log(args);

          profile = {
            linkedin_url: normalizeStr(args.linkedin_url),
            email: normalizeStr(args.email),
            contact_number: normalizeStr(args.contact_number),
            website_url: normalizeStr(args.website_url),
            description: normalizeStr(args.description),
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
      } else {
        console.log("[TOOL] No tool in this message");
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
          website_url: normalizeStr(parsed.website_url),
          description: normalizeStr(parsed.description),
        };
        console.log(
          `[ProfileScrape] Parsed fallback profile content for sponsor="${sponsorName}"`,
          profile,
        );
      } else {
        const text = fullResponse;
        const extract = (label: string) => {
          const regex = new RegExp(
            `${label}[:\-–]?\s*(https?://[^\s,]+|[^\n,]+)`,
            "i",
          );
          const match = text.match(regex);
          return match ? match[1].trim() : null;
        };

        const extractedWebsite = extract("official website") || extract("website");
        const extractedLinkedIn =
          extract("linkedin company page") || extract("linkedin page") ||
          extract("linkedin");
        const extractedEmail = extract("email");
        const extractedPhone = extract("phone number") || extract("phone");

        if (extractedWebsite || extractedLinkedIn || extractedEmail || extractedPhone) {
          profile = {
            linkedin_url: normalizeStr(extractedLinkedIn),
            email: normalizeStr(extractedEmail),
            contact_number: normalizeStr(extractedPhone),
            website_url: normalizeStr(extractedWebsite),
            description: normalizeStr(text),
          };
          console.log(
            `[ProfileScrape] Parsed fallback text profile content for sponsor="${sponsorName}"`,
            profile,
          );
        }
      }
    } catch (parseError: any) {
      console.error(
        `[ProfileScrape] Fallback parse failed for sponsor="${sponsorName}"`,
        parseError?.message,
      );
    }
  }

  if (!gotToolResult) {
    console.warn(`[ProfileScrape] No tool result for sponsor="${sponsorName}"`);
  }

  console.log(
    `[ProfileScrape] extractProfileViaAgent stopped for sponsor="${sponsorName}" | gotToolResult=${gotToolResult}`,
  );

  return profile;
}

// =====================================================
// READ HELPER — FETCH EXISTING PROFILE BY SPONSOR_ID
// =====================================================

/**
 * Fetch the existing sponsor_profile row for a single sponsor_id.
 * If multiple rows exist for the same sponsor_id, pick the most complete
 * canonical row (highest non-null field count, tie-break by smallest id).
 */
async function fetchExistingProfile(
  kaman: any,
  sponsorId: number,
): Promise<ExistingProfileRow | undefined> {
  const result = await kaman.kdl.query({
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
      "description",
      "sponsor_name",
    ],
    where: `sponsor_id = ${sponsorId}`,
  });

  const rows: ExistingProfileRow[] = Array.isArray(result?.data)
    ? (result.data as unknown as ExistingProfileRow[])
    : [];

  if (rows.length === 0) return undefined;

  let best: ExistingProfileRow | undefined;
  let bestScore = -1;
  for (const row of rows) {
    const sid = Number(row?.sponsor_id);
    if (Number.isNaN(sid)) continue;
    const normalized: ExistingProfileRow = {
      id: Number(row.id),
      sponsor_id: sid,
      linkdin_url: normalizeStr(row.linkdin_url),
      email: normalizeStr(row.email),
      contact_number: normalizeStr(row.contact_number),
      website_url: normalizeStr(row.website_url),
      description: normalizeStr(row.description),
      sponsor_name: normalizeStr(row.sponsor_name),
    };
    const score = countProfileFields(normalized);
    if (
      score > bestScore ||
      (score === bestScore && best && normalized.id < best.id)
    ) {
      best = normalized;
      bestScore = score;
    }
  }
  return best;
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
  console.log("=============insertSponsorProfile===============");
  console.log("profileId", profileId);
  console.log("sponsorId", sponsorId);
  console.log("fields", fields);
  console.log("=============insertSponsorProfile===============");

  const cols = `"id", "sponsor_id", "linkdin_url", "email", "website_url", "contact_number", "description", "sponsor_name", "created_at", "updated_at"`;
  const vals = [
    profileId,
    sponsorId,
    sqlVal(fields.linkedin_url),
    sqlVal(fields.email),
    sqlVal(fields.website_url),
    sqlVal(fields.contact_number),
    sqlVal(fields.description),
    sqlVal(fields.sponsor_name),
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

  console.log("[SponsorProfile] Updating profile", {
    rowId,
    fields,
    now,
  });

  const sql = `
    UPDATE "main"."sponsor_profile"
    SET
      "linkdin_url"    = ${sqlVal(fields.linkedin_url)},
      "email"          = ${sqlVal(fields.email)},
      "website_url"    = ${sqlVal(fields.website_url)},
      "contact_number" = ${sqlVal(fields.contact_number)},
      "description"    = ${sqlVal(fields.description)},
      "sponsor_name"   = ${sqlVal(fields.sponsor_name)},
      "updated_at"     = ${sqlVal(now)}
    WHERE "id" = ${rowId}
  `;

  console.log("[SponsorProfile] Generated SQL:", sql);

  const result = await execSQL(kaman, sql);

  console.log("[SponsorProfile] Update Result:", {
    rowId,
    success: result,
  });

  return result;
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
    console.log("=====================sponsorIdParam===================");
    console.log(sponsorIdParam);
    console.log("=====================sponsorIdParam===================");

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
      `[ProfileScrape] === START === lakehouse=${KDL_LAKEHOUSE} | expert=${PROFILE_SCRAPE_EXPERT_ID} | sponsor_id=${sponsorIdParam || "all"}`,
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

    const sponsorId = Number(sponsorIdParam);
    if (!sponsorIdParam || !Number.isFinite(sponsorId) || sponsorId <= 0) {
      return NextResponse.json(
        { error: "Valid sponsor_id is required" },
        { status: 400 },
      );
    }

    // -----------------------------------------------
    // FETCH SINGLE SPONSOR BY ID
    // -----------------------------------------------
    console.log(`[ProfileScrape] Fetching sponsor_id=${sponsorId}`);
    const sponsorResult = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName: "main",
      tableName: "sponsors",
      columns: ["id", "name", "website_url"],
      where: `id = ${sponsorId}`,
    });

    const sponsorsRows: SponsorRow[] = Array.isArray(sponsorResult.data)
      ? (sponsorResult.data as unknown as SponsorRow[])
      : [];

    if (sponsorsRows.length === 0) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }

    const sponsor = sponsorsRows[0];
    const sponsorWebsiteUrl = normalizeStr(sponsor.website_url);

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
      console.log("=============lastRow===============");
      console.log(lastRow);
      console.log("=============lastRow===============");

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
    // PROCESS SINGLE SPONSOR
    //   fetch existing → call agent → insert or update
    // -----------------------------------------------
    const processed = 1;
    let inserted = 0;
    let updated = 0;
    let failed = 0;

    const inserted_sponsors: SponsorSummary[] = [];
    const updated_sponsors: SponsorSummary[] = [];
    const failed_sponsors: FailedSummary[] = [];

    const now = new Date().toISOString();

    let existing: ExistingProfileRow | undefined;
    try {
      existing = await fetchExistingProfile(kaman, sponsor.id);
    } catch (fetchErr: any) {
      console.error(
        `[ProfileScrape] Failed fetching existing profile for sponsor_id=${sponsor.id}`,
        fetchErr?.message,
      );
    }

    if (existing) {
      console.log(`[ProfileScrape] sponsor_id=${sponsor.id} already exists`);
    }

    try {
      const scraped = await extractProfileViaAgent(
        kaman,
        sponsor.name,
        sponsorWebsiteUrl,
        existing?.description ?? null,
      );
      console.log("=================== scraped data====================");
      console.log(scraped);
      console.log("=================== scraped data====================");

      const candidate = buildCandidateProfile(
        existing,
        scraped,
        sponsorWebsiteUrl,
        sponsor.name,
      );

      if (existing) {
        if (profileFieldsDiffer(existing, candidate)) {
          console.log(`[ProfileScrape] Updating existing profile`);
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
          } else {
            failed++;
            failed_sponsors.push({
              sponsor_id: sponsor.id,
              name: sponsor.name,
              reason: "update_failed",
            });
          }
        } else {
          console.log(
            `[ProfileScrape] Existing sponsor profile is already up to date`,
          );
        }
      } else {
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

    // -----------------------------------------------
    // RESPONSE SUMMARY
    // -----------------------------------------------
    const response: ScrapeProfileResponse = {
      processed,
      inserted,
      updated,
      failed,
      details: {
        inserted_sponsors,
        updated_sponsors,
        failed_sponsors,
      },
    };

    console.log(
      `[ProfileScrape] DONE | processed=${processed} inserted=${inserted} updated=${updated} failed=${failed}`,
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
