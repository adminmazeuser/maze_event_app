import { NextRequest, NextResponse } from "next/server";
import { insertRows, nextId, query, queryOne, sql, updateRows } from "@/lib/kdlDb";
import { getToken } from "@/lib/auth";
import { runAgentWithUiTool, type AgentUiTool } from "@/lib/kamanAgent";
import { agentErrorFromException, agentErrorFromResult, AgentRunError } from "@/lib/agentErrors";

// =====================================================
// CONFIG
// =====================================================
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
// DB WRITE HELPER
// =====================================================

/** Run a write; log and return false on error (the old per-row write semantics). */
async function execWrite(label: string, write: () => Promise<unknown>): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (error: any) {
    console.error(`[ProfileScrape:WRITE] FAILED ${label}`, { message: error?.message });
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
    const run = await runAgentWithUiTool<Record<string, unknown>>({
      token,
      agentId: PROFILE_SCRAPE_EXPERT_ID,
      prompt,
      uiTool: PROFILE_EXTRACTION_TOOL,
      sessionName: `scrape-profile-${Date.now()}-${Math.floor(Math.random() * 10000)}`,
      toolResultMessage: () => "Profile received",
      label: "[ProfileScrape:Agent]",
    });

    const toolArgs = run.toolArgs;
    if (!toolArgs) {
      // No result: report why (timeout, agent error, …) instead of saving an empty profile
      throw agentErrorFromResult("AI Populate", run);
    }
    gotToolResult = true;
    profile = {
      linkedin_url: normalizeStr(toolArgs.linkedin_url),
      email: normalizeStr(toolArgs.email),
      contact_number: normalizeStr(toolArgs.contact_number),
      website_url: normalizeStr(toolArgs.website_url),
      description: normalizeStr(toolArgs.description),
    };
  } catch (error: any) {
    console.error(
      `[ProfileScrape] Agent run failed for sponsor="${sponsorName}"`,
      error?.message,
    );
    throw error instanceof AgentRunError ? error : agentErrorFromException("AI Populate", error);
  }

  console.log(
    `[ProfileScrape] Agent done | sponsor="${sponsorName}" | gotToolResult=${gotToolResult}`,
    profile,
  );

  return profile;
}

// =====================================================
// READ HELPERS
// =====================================================

const INT4_MAX = 2147483647;

/** A non-integer / out-of-range id matches no row (as `id = <n>` did in SQL). */
function isIntId(id: number): boolean {
  return Number.isInteger(id) && Math.abs(id) <= INT4_MAX;
}

/**
 * Fetch the existing sponsor_profile row for a single sponsor_id.
 * If multiple rows exist for the same sponsor_id, pick the most complete
 * canonical row (highest non-null field count, tie-break by smallest id).
 */
async function fetchExistingProfile(
  sponsorId: number,
): Promise<ExistingProfileRow | undefined> {
  if (!isIntId(sponsorId)) return undefined;

  const rows = await query<{
    id: number;
    sponsor_id: number;
    linkedin_url: string | null;
    email: string | null;
    contact_number: string | null;
    website_url: string | null;
    description: string | null;
    sponsor_name: string | null;
  }>(sql`
    SELECT id, sponsor_id, linkedin_url, email, contact_number, website_url, description, sponsor_name
    FROM sponsor_profile
    WHERE sponsor_id = ${sponsorId}
  `);

  let best: ExistingProfileRow | undefined;
  let bestScore = -1;
  for (const row of rows) {
    const normalized: ExistingProfileRow = {
      id: row.id,
      sponsor_id: row.sponsor_id,
      linkdin_url: normalizeStr(row.linkedin_url),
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

/**
 * Validate a sponsor exists. Returns the single SponsorRow, or null if missing.
 */
async function fetchSponsor(sponsorId: number): Promise<SponsorRow | null> {
  if (!isIntId(sponsorId)) return null;
  return queryOne<SponsorRow>(
    sql`SELECT id, name, website_url FROM sponsors WHERE id = ${sponsorId}`,
  );
}

/**
 * Look up the next sponsor_profile id (MAX(id)+1). Retries up to 3 times and
 * returns null when the lookup never succeeded (→ 503).
 */
async function allocateNextProfileId(): Promise<number | null> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await nextId("sponsor_profile");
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
// WRITE HELPERS — INSERT / UPDATE
// =====================================================

/** Profile fields → sponsor_profile columns (sponsor_name is NOT NULL: a null fails the write, as before). */
function profileColumns(fields: ProfileFields) {
  return {
    linkedin_url: fields.linkedin_url ?? null,
    email: fields.email ?? null,
    website_url: fields.website_url ?? null,
    contact_number: fields.contact_number ?? null,
    description: fields.description ?? null,
    sponsor_name: fields.sponsor_name as string,
  };
}

/**
 * INSERT a fresh sponsor_profile row. Caller MUST guarantee sponsor_id has
 * no existing row. Uses the id looked up before the agent call, unless
 * another request has taken it meanwhile (then a fresh MAX(id)+1).
 */
async function insertSponsorProfile(
  profileId: number,
  sponsorId: number,
  fields: ProfileFields,
  now: Date,
): Promise<boolean> {
  return execWrite(`INSERT sponsor_profile sponsor_id=${sponsorId}`, async () => {
    const data = {
      sponsor_id: sponsorId,
      ...profileColumns(fields),
      created_at: now,
      updated_at: now,
    };
    const taken = await queryOne(sql`SELECT id FROM sponsor_profile WHERE id = ${profileId}`);
    const id = taken ? await nextId("sponsor_profile") : profileId;
    await insertRows("sponsor_profile", [{ id, ...data }]);
  });
}

/**
 * UPDATE the existing row (by primary-key id) with new field values
 * and bump updated_at.
 */
async function updateSponsorProfile(
  rowId: number,
  fields: ProfileFields,
  now: Date,
): Promise<boolean> {
  return execWrite(`UPDATE sponsor_profile id=${rowId}`, () =>
    updateRows(
      "sponsor_profile",
      { ...profileColumns(fields), updated_at: now },
      sql`id = ${rowId}`,
    ),
  );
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
      `[ProfileScrape] === START === expert=${PROFILE_SCRAPE_EXPERT_ID} | sponsor_id=${sponsorId}`,
    );

    // -----------------------------------------------
    // PARALLEL READS:
    //   sponsor row, existing profile, next available profile id
    // -----------------------------------------------
    const [sponsor, existing, nextProfileIdRaw] = await Promise.all([
      fetchSponsor(sponsorId),
      fetchExistingProfile(sponsorId).catch((err: any) => {
        console.error(
          `[ProfileScrape] fetchExistingProfile failed for sponsor_id=${sponsorId}`,
          err?.message,
        );
        return undefined;
      }),
      allocateNextProfileId(),
    ]);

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

    const now = new Date();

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
          const ok = await updateSponsorProfile(existing.id, candidate, now);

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
      // The agent couldn't run or returned nothing: tell the admin why
      if (err instanceof AgentRunError) {
        return NextResponse.json(
          { error: err.message, reason: err.reason },
          { status: err.status },
        );
      }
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
