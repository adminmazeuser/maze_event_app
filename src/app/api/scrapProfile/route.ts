import { NextRequest, NextResponse } from "next/server";
import { pgCreateTable, pgDb, pgInsertRows, pgTableExists, pgUpdateRows } from "@/lib/db";
import { getKamanClient } from "@/lib/kaman";
import { getToken } from "@/lib/auth";
import { runAgentWithUiTool, type AgentUiTool } from "@/lib/kamanAgent";
import { TABLES } from "@/lib/kdl";

// =====================================================
// CONFIG
// =====================================================
const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";
const PROFILE_SCRAPE_EXPERT_ID =
  // process.env.SCRAPE_SPONSOR_PROFILE_ID || "942_0";
  process.env.SCRAPE_SPONSOR_PROFILE_ID || "fbdda242-9ff0-40cf-8ab8-56bdbbfbf3a3";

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
      existingProfile.website_url ,
      // normalizeStr(sponsorWebsiteUrl),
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
const PROFILE_EXTRACTION_TOOL: AgentUiTool = {
  name: "return_profile",
  description:
    "Return the extracted sponsor profile/contact data as a structured object. Call this tool with whatever fields you found (use null/empty for anything you could not find).",
  inputSchema: {
    type: "object",
    properties: {
      linkedin_url: {
        type: ["string", "null"],
        description: "Official LinkedIn company or profile URL for the sponsor (or null if not found)",
      },
      email: {
        type: ["string", "null"],
        description: "Public contact email for the sponsor (or null if not found)",
      },
      contact_number: {
        type: ["string", "null"],
        description: "Public contact phone number for the sponsor (or null if not found)",
      },
      website_url: {
        type: ["string", "null"],
        description: "Official company website URL for the sponsor (or null if not found)",
      },
      description: { type: ["string", "null"], description: "Description" },
    },
  },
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
 * Run a KDL row write (insert/update). The v1 query-sql endpoint is
 * read-only, so writes go through the rows endpoints instead of SQL.
 */
async function execWrite(label: string, write: () => Promise<unknown>): Promise<boolean> {
  try {
    console.log(`[ProfileScrape:WRITE] ${label}`);
    await write();
    console.log(`[ProfileScrape:WRITE] OK`);
    return true;
  } catch (error: any) {
    console.error(`[ProfileScrape:WRITE] FAILED`, {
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
  token: string | null | undefined,
  sponsorName: string,
  websiteUrl: string | null,
  existingDescription: string | null,
): Promise<ExtractedProfile> {
  const sourceType = websiteUrl ? "website" : "name";
  const source = websiteUrl || sponsorName;
  const descriptionForPrompt =
    existingDescription?.trim() || "Not available";

  const prompt = PROFILE_EXTRACTION_PROMPT
    .replace(/\{\{sponsor_name\}\}/g, sponsorName)
    .replace(/\{\{description\}\}/g, descriptionForPrompt);

  console.log(
    `[ProfileScrape] Agent call | sponsor="${sponsorName}" | source_type=${sourceType} | source=${source}`,
  );

  let profile: ExtractedProfile = {
    linkedin_url: null,
    email: null,
    contact_number: null,
    website_url: null,
    description: null,
  };
  let gotToolResult = false;

  try {
    const { toolArgs } = await runAgentWithUiTool<Record<string, unknown>>({
      token,
      agentId: PROFILE_SCRAPE_EXPERT_ID,
      prompt,
      uiTool: PROFILE_EXTRACTION_TOOL,
      sessionName: `scrape-profile-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      toolResultMessage: () => "Profile received",
      label: "[ProfileScrape:Agent]",
    });

    if (toolArgs) {
      gotToolResult = true;
      profile = {
        linkedin_url: normalizeStr(toolArgs.linkedin_url),
        email: normalizeStr(toolArgs.email),
        contact_number: normalizeStr(toolArgs.contact_number),
        website_url: normalizeStr(toolArgs.website_url),
        description: normalizeStr(toolArgs.description),
      };
    }
  } catch (error: any) {
    console.error(
      `[ProfileScrape] Agent run failed for sponsor="${sponsorName}"`,
      error?.message,
    );
  }

  console.log(
    `[ProfileScrape] Agent done | sponsor="${sponsorName}" | gotToolResult=${gotToolResult}`,
    profile,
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
  const result = await pgDb.query({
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
  token: string | undefined,
  profileId: number,
  sponsorId: number,
  fields: ProfileFields,
  now: string,
): Promise<boolean> {
  return execWrite(`INSERT sponsor_profile sponsor_id=${sponsorId}`, () =>
    pgInsertRows(token, KDL_LAKEHOUSE, "main", "sponsor_profile", [
      {
        id: profileId,
        sponsor_id: sponsorId,
        linkdin_url: fields.linkedin_url ?? null,
        email: fields.email ?? null,
        website_url: fields.website_url ?? null,
        contact_number: fields.contact_number ?? null,
        description: fields.description ?? null,
        sponsor_name: fields.sponsor_name ?? null,
        created_at: now,
        updated_at: now,
      },
    ]),
  );
}

/**
 * UPDATE the existing row (by primary-key id) with new field values
 * and bump updated_at.
 */
async function updateSponsorProfile(
  token: string | undefined,
  rowId: number,
  fields: ProfileFields,
  now: string,
): Promise<boolean> {
  return execWrite(`UPDATE sponsor_profile id=${rowId}`, () =>
    pgUpdateRows(
      token,
      KDL_LAKEHOUSE,
      "main",
      "sponsor_profile",
      {
        linkdin_url: fields.linkedin_url ?? null,
        email: fields.email ?? null,
        website_url: fields.website_url ?? null,
        contact_number: fields.contact_number ?? null,
        description: fields.description ?? null,
        sponsor_name: fields.sponsor_name ?? null,
        updated_at: now,
      },
      `"id" = ${Number(rowId)}`,
    ),
  );
}

/**
 * Validate a sponsor exists. Returns the single SponsorRow, or null if missing.
 */
async function fetchSponsor(
  kaman: any,
  sponsorId: number,
): Promise<SponsorRow | null> {
  const result = await pgDb.query({
    lakeName: KDL_LAKEHOUSE,
    schemaName: "main",
    tableName: "sponsors",
    columns: ["id", "name", "website_url"],
    where: `id = ${sponsorId}`,
  });
  const rows = Array.isArray(result?.data)
    ? (result.data as unknown as SponsorRow[])
    : [];
  return rows[0] ?? null;
}

/**
 * Allocate the next sponsor_profile id. Retries up to 3 times.
 * Distinguishes "empty table" (safe to start at 1) from "fetch failed"
 * (must NOT default to 1 — would collide with existing rows). Returns
 * null when the lookup never succeeded.
 */
async function allocateNextProfileId(kaman: any): Promise<number | null> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const result = await pgDb.query({
        lakeName: KDL_LAKEHOUSE,
        schemaName: "main",
        tableName: "sponsor_profile",
        orderBy: "id DESC",
        limit: 1,
      });
      const rows = Array.isArray(result?.data) ? result.data : [];
      if (rows.length === 0) return 1;
      const lastId = Number((rows[0] as { id?: unknown })?.id ?? 0);
      return (Number.isFinite(lastId) ? lastId : 0) + 1;
    } catch (err) {
      lastErr = err;
      console.warn(
        `[ProfileScrape] next-id lookup attempt ${attempt} failed:`,
        (err as { message?: string })?.message,
      );
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 300 * attempt));
      }
    }
  }
  console.error(
    `[ProfileScrape] Could not allocate profile id after retries`,
    (lastErr as { message?: string })?.message,
  );
  return null;
}

// =====================================================
// ROUTE: POST /api/scrapProfile
// =====================================================
export async function POST(_request: NextRequest) {
  try {
    // -----------------------------------------------
    // PARAMS + AUTH
    // -----------------------------------------------
    const sponsorIdParam = new URL(_request.url).searchParams.get("sponsor_id");
    const sponsorId = Number(sponsorIdParam);
    if (!sponsorIdParam || !Number.isFinite(sponsorId) || sponsorId <= 0) {
      return NextResponse.json(
        { error: "Valid sponsor_id is required" },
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

    console.log(
      `[ProfileScrape] === START === lakehouse=${KDL_LAKEHOUSE} | expert=${PROFILE_SCRAPE_EXPERT_ID} | sponsor_id=${sponsorId}`,
    );

    const kaman = getKamanClient(token);
console.log("=================Kaman Details===============");

console.log(kaman,"=================kaman")

console.log("=================Kaman Details===============");
    // -----------------------------------------------
    // ENSURE REQUIRED TABLES EXIST (parallel)
    // -----------------------------------------------
    await Promise.all(
      ["sponsors", "sponsor_profile"].map(async (tableName) => {
        const exists = await pgTableExists(token, "main", tableName);
        if (!exists) {
          const tableDef = TABLES.find((t) => t.table_name === tableName);
          if (tableDef) {
            await pgCreateTable(token, tableDef);
            console.log(`[ProfileScrape] Created table=${tableName}`);
          }
        }
      }),
    );

    // -----------------------------------------------
    // PARALLEL READS:
    //   sponsor row, existing profile, next available profile id
    // -----------------------------------------------
    const [sponsor, existing, nextProfileIdRaw] = await Promise.all([
      fetchSponsor(kaman, sponsorId),
      fetchExistingProfile(kaman, sponsorId).catch((err: any) => {
        console.error(
          `[ProfileScrape] fetchExistingProfile failed for sponsor_id=${sponsorId}`,
          err?.message,
        );
        return undefined;
      }),
      allocateNextProfileId(kaman),
    ]);
console.log("=================Existing Details===============");

console.log(sponsor,"=================sponsor")

console.log(existing,"=================existing")
console.log(nextProfileIdRaw,"=================nextProfileIdRaw")

console.log("=================Existing Details===============");

    if (!sponsor) {
      return NextResponse.json({ error: "Sponsor not found" }, { status: 404 });
    }
    if (nextProfileIdRaw == null) {
      return NextResponse.json(
        {
          error:
            "Could not allocate profile id (lakehouse unreachable). Please retry.",
        },
        { status: 503 },
      );
    }

    const sponsorWebsiteUrl = normalizeStr(sponsor.website_url);
    let nextProfileId = nextProfileIdRaw;

    // -----------------------------------------------
    // PROCESS SINGLE SPONSOR
    //   call agent → insert or update
    // -----------------------------------------------
    const processed = 1;
    let inserted = 0;
    let updated = 0;
    let failed = 0;

    const inserted_sponsors: SponsorSummary[] = [];
    const updated_sponsors: SponsorSummary[] = [];
    const failed_sponsors: FailedSummary[] = [];

    const now = new Date().toISOString();

    try {
      const scraped = await extractProfileViaAgent(
        token,
        sponsor.name,
        sponsorWebsiteUrl,
        existing?.description ?? null,
      );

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
            token,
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
          token,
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
