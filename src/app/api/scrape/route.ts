import { NextRequest, NextResponse } from "next/server";
import type { sponsors } from "@prisma/client";
import { prisma, Prisma, createWithNextId, nextId, isUniqueViolation, serialize } from "@/lib/prisma";
import { getToken } from "@/lib/auth";
import { runAgentWithUiTool, type AgentUiTool } from "@/lib/kamanAgent";
import { AgentRunError, agentErrorFromException, agentErrorFromResult } from "@/lib/agentErrors";

/** Summary prefix of an event's first scrape log (status "No Changes") */
const FIRST_SCRAPE_PREFIX = "First scrape. ";

const SCRAPE_EXPERT_ID = process.env.SCRAPE_EXPERT_ID || "8ebbe405-28b4-4379-9e6a-d74b98df1cbf";

interface ExtractedSponsor {
  name: string;
  tier?: string;
  logo_url?: string;
  website_url?: string;
}

// uiTool definition for structured sponsor extraction results
const SPONSOR_EXTRACTION_TOOL: AgentUiTool = {
  name: "return_sponsors",
  description:
    "Return the sponsors extracted from the page as a structured list. Each sponsor has exactly four fields: name, tier, logo_url, website_url. Include actual sponsors only (no partner-only organizations). Always call this tool once extraction is finished, with an empty sponsors array if none were found.",
  inputSchema: {
    type: "object",
    required: ["sponsors"],
    additionalProperties: false,
    properties: {
      sponsors: {
        type: "array",
        description: "Sponsors found on the page, each listed once",
        items: {
          type: "object",
          required: ["name", "tier", "logo_url", "website_url"],
          additionalProperties: false,
          properties: {
            name: {
              type: "string",
              description: "Sponsor company/organization name exactly as shown on the page",
            },
            tier: {
              type: "string",
              description:
                'Sponsor classification shown on the page, without the word "Sponsors" (e.g. "Official Sponsors" → "Official", "Gold Sponsors" → "Gold", "Title Sponsor" → "Title"). Use an explicitly stated tier first, otherwise derive it from the sponsor section heading. Empty string if the page gives no classification.',
            },
            logo_url: {
              type: "string",
              description:
                "Absolute URL of the sponsor logo image (resolve relative paths against the event website's domain). Empty string if none.",
            },
            website_url: {
              type: "string",
              description:
                "Sponsor website URL, only if the page actually links to it. Empty string if there is no link.",
            },
          },
        },
      },
    },
  },
};

const EXTRACTION_PROMPT = `Extract all sponsors from the following event page.

URL: {URL}

You are an automated system with NO human in the loop. Do NOT ask questions or wait for confirmation. The URL already points to the sponsors page, so avoid unnecessary navigation.

HOW TO READ THE PAGE
1. Jina AI first: fetch https://r.jina.ai/ followed by the URL above (e.g. https://r.jina.ai/https://example.com/sponsors) with fetchFromInternet (or curl).
2. Start extracting sponsors as soon as the content arrives. Do not wait to iterate over the whole page before processing sponsors, but keep scanning the entire content for further sponsors and tier sections.
3. Only if Jina fails completely, fall back to the vm_browser tools.
4. Do not retry excessively: if the page still cannot be loaded after 4 attempts in total, stop and return an empty array.
5. If the page is blocked or only partly rendered, still extract whatever sponsor information is available. Partial results are better than none.

WHAT TO EXTRACT
For each sponsor return exactly these four fields:
- name: the sponsor's name as shown.
- tier: the sponsor classification displayed on the website, without the word "Sponsors". Examples:
    "Official Sponsors" → "Official"
    "Gold Sponsors" → "Gold"
    "Silver Sponsors" → "Silver"
    "Bronze Sponsors" → "Bronze"
    "Platinum Sponsors" → "Platinum"
    "Diamond Sponsors" → "Diamond"
    "Conference Sponsors" → "Conference"
    "Summit Sponsors" → "Summit"
    "Title Sponsors" / "Title Sponsor" → "Title"
- logo_url: absolute URL of the logo image. Resolve relative URLs (e.g. "/img/logo.png") against the original website's domain.
- website_url: only when the page actually links to the sponsor's site. Otherwise an empty string.

TIER RULES
- Use the classification exactly as the website shows it.
- If a tier is stated explicitly for a sponsor, that takes priority over the section heading.
- If only a section heading exists, derive the tier from that heading.
- Never leave tier empty when a clear sponsor classification is shown.
- Never assign a tier from logo size, position or prominence.
- Do not confuse advertised sponsorship packages (e.g. "Become a Gold Sponsor", package price lists) with tiers actually assigned to sponsors.
- If there is no classification at all, use an empty string.

WHO TO EXCLUDE
Extract actual sponsors only. Do NOT include organizations listed only under partner sections, such as:
Media Partners, Knowledge Partners, Strategic Partners, Academic Partners, Technology Partners, Community Partners, Event Partners, Supporting Partners (or any other "... Partners" section).
If an organization appears in both a sponsor section and a partner section, include it once, with its sponsor tier.

GENERAL
- List each sponsor once (no duplicates).
- Never invent names, tiers, logos or links. Use an empty string for anything not on the page.
- Always finish by calling the return_sponsors tool, even if the sponsors array is empty (no sponsors found or the page could not be loaded).`;

const INT4_MAX = 2147483647;

type NewSponsor = Omit<Prisma.sponsorsCreateManyInput, "id">;

/** Sponsors are returned as full rows (old `SELECT *`), so keep the __kaman_id column name. */
function sponsorsJson(rows: sponsors[]) {
  return serialize(rows.map(({ kaman_id, ...rest }) => ({ ...rest, __kaman_id: kaman_id })));
}

/** Insert new sponsors with consecutive ids (MAX(id)+1…), retrying if another request took them. */
async function insertSponsors(rows: NewSponsor[], attempts = 5): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await prisma.$transaction(async (tx) => {
        const firstId = await nextId(tx.sponsors);
        await tx.sponsors.createMany({
          data: rows.map((row, i) => ({ ...row, id: firstId + i })),
        });
      });
      return;
    } catch (error) {
      if (attempt < attempts && isUniqueViolation(error)) continue;
      throw error;
    }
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

    const eventId = Number(event_id);
    if (!Number.isFinite(eventId)) {
      throw new Error(`Invalid event_id: ${event_id}`);
    }
    // A non-integer / out-of-range id matches no row (as `id = <n>` did in SQL)
    const validEventId = Number.isInteger(eventId) && Math.abs(eventId) <= INT4_MAX;

    console.log(`[Scrape] === START === event_id=${event_id}`);

    // =====================================================
    // FETCH EVENT + EXISTING SPONSORS
    // =====================================================
    const [event, existingSponsors, previousLog] = await Promise.all([
      validEventId
        ? prisma.events.findUnique({
            where: { id: eventId },
            select: { name: true, sponsors_portal_link: true },
          })
        : null,
      validEventId ? prisma.sponsors.findMany({ where: { event_id: eventId } }) : [],
      // Any earlier scrape log for this event? None = this is its first scrape
      validEventId
        ? prisma.scrape_logs.findFirst({ where: { event_id: eventId }, select: { id: true } })
        : null,
    ]);

    // Event not found
    if (!event) {
      return NextResponse.json({ error: "Event not found" }, { status: 404 });
    }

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

    console.log(`[Scrape] Existing sponsors=${existingSponsors.length}`);

    // =====================================================
    // SCRAPE SPONSORS USING AI AGENT
    // =====================================================
    // An agent failure (credits, login, timeout, …) is returned as an error
    // with its real reason, and no scrape log is written for it.
    let extractedSponsors: ExtractedSponsor[];
    try {
      extractedSponsors = await extractSponsorsViaAgent(token, sponsorUrl);
    } catch (error) {
      const agentError = agentErrorFromException("Scraper", error);
      console.error(`[Scrape] Agent failed for event ${eventId}: ${agentError.message}`);
      return NextResponse.json(
        { error: agentError.message, reason: agentError.reason },
        { status: agentError.status },
      );
    }
    console.log(`[Scrape] Extracted sponsors=${extractedSponsors.length}`);

    const now = new Date();

    // =====================================================
    // NO SPONSORS FOUND
    // =====================================================
    if (extractedSponsors.length === 0) {
      await saveScrapeLog(eventId, now, false, "No sponsors found on page", 0);

      return NextResponse.json({
        sponsors: sponsorsJson(existingSponsors),
        changes: {
          added: 0,
          modified: 0,
          removed: 0,
        },
      });
    }

    // =====================================================
    // PLAN WRITES FOR EACH SCRAPED SPONSOR
    // =====================================================
    const existingByName = new Map(
      existingSponsors.map((s) => [s.name.toLowerCase(), s]),
    );

    const toInsert: NewSponsor[] = [];
    // Updates and changed-flag resets, in scrape order
    const updates: { name: string; id: number; reset: boolean; data: Prisma.sponsorsUpdateManyMutationInput }[] = [];
    let unchangedCount = 0;

    for (const sp of extractedSponsors) {
      // Find existing sponsor by name
      const existing = existingByName.get(sp.name.toLowerCase());

      // NEW SPONSOR → INSERT
      if (!existing) {
        toInsert.push({
          event_id: eventId,
          name: sp.name,
          logo_url: sp.logo_url || null,
          tier: sp.tier || null,
          website_url: sp.website_url || null,
          changed: false,
          created_at: now,
          updated_at: now,
        });
        continue;
      }

      const hasChanges =
        (sp.tier || null) !== (existing.tier || null) ||
        (sp.logo_url || null) !== (existing.logo_url || null) ||
        (sp.website_url || null) !== (existing.website_url || null);

      // EXISTING + DATA CHANGED → UPDATE
      if (hasChanges) {
        updates.push({
          name: sp.name,
          id: existing.id,
          reset: false,
          data: {
            logo_url: sp.logo_url || null,
            tier: sp.tier || null,
            website_url: sp.website_url || null,
            changed: true,
            updated_at: now,
          },
        });
        continue;
      }

      // EXISTING + NO DATA CHANGES → reset a previous changed=true back to false
      if (existing.changed === true) {
        updates.push({
          name: sp.name,
          id: existing.id,
          reset: true,
          data: { changed: false, updated_at: now },
        });
      }
      unchangedCount++;
    }

    // =====================================================
    // WRITE: bulk insert new sponsors, batched updates
    // =====================================================
    const [insertOk, updateOk] = await Promise.all([
      toInsert.length === 0
        ? true
        : insertSponsors(toInsert).then(
            () => true,
            (error: any) => {
              console.error(`[Scrape] Failed to insert new sponsors:`, error?.message);
              return false;
            },
          ),
      updates.length === 0
        ? true
        : prisma
            .$transaction(
              updates.map((u) =>
                prisma.sponsors.updateMany({
                  where: { id: u.id, event_id: eventId },
                  data: u.data,
                }),
              ),
            )
            .then(
              () => true,
              (error: any) => {
                console.error(`[Scrape] Failed to update sponsors:`, error?.message);
                return false;
              },
            ),
    ]);

    const addedNames = insertOk ? toInsert.map((s) => s.name) : [];
    const modifiedNames = updateOk ? updates.filter((u) => !u.reset).map((u) => u.name) : [];
    const addedCount = addedNames.length;
    const modifiedCount = modifiedNames.length;
    const processedCount = addedCount + modifiedCount + unchangedCount;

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

    // The event's first scrape in the logs is the starting point, so it is
    // never "Changes". From the second scrape on, "Changes" means something
    // differs from the sponsors saved before (added, updated or removed).
    const isFirstScrape = !previousLog;
    const changesDetected = !isFirstScrape && summaryParts.length > 0;

    const summary = isFirstScrape
      ? `${FIRST_SCRAPE_PREFIX}${summaryParts.length > 0 ? summaryParts.join(". ") : "No changes detected."}`
      : changesDetected
        ? summaryParts.join(". ")
        : "No changes detected.";

    console.log(`[Scrape] First scrape=${isFirstScrape} | Summary=${summary}`);

    // =====================================================
    // SAVE SCRAPE LOG + FETCH FINAL SPONSOR LIST
    // =====================================================
    const [, updatedSponsors] = await Promise.all([
      saveScrapeLog(eventId, now, changesDetected, summary, extractedSponsors.length),
      prisma.sponsors.findMany({
        where: { event_id: eventId },
        orderBy: { name: "asc" },
      }),
    ]);

    console.log(`[Scrape] DONE | processed=${processedCount}`);

    // =====================================================
    // FINAL RESPONSE
    // =====================================================
    return NextResponse.json({
      sponsors: sponsorsJson(updatedSponsors),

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
 * Save a scrape log entry (errors are logged, not thrown)
 */
async function saveScrapeLog(
  eventId: number,
  scrapedAt: Date,
  changesDetected: boolean,
  summary: string,
  sponsorsFound: number,
) {
  try {
    await createWithNextId(prisma.scrape_logs, (id) =>
      prisma.scrape_logs.create({
        data: {
          id,
          event_id: eventId,
          scraped_at: scrapedAt,
          changes_detected: changesDetected,
          summary,
          sponsors_found: sponsorsFound,
        },
        select: { id: true },
      }),
    );
  } catch (error: any) {
    console.error(`[Scrape] Failed to save scrape log:`, error?.message);
  }
}

/**
 * Extract sponsors using the Kaman scraping agent.
 * Sends the URL to the agent and receives structured sponsor data through
 * the return_sponsors uiTool.
 */
/**
 * Returns the sponsors the agent found (possibly none). Throws an
 * AgentRunError when the agent could not run or returned no result.
 */
async function extractSponsorsViaAgent(
  token: string | null | undefined,
  url: string,
): Promise<ExtractedSponsor[]> {
  console.log(`[Scrape:Agent] START | agent=${SCRAPE_EXPERT_ID} | url=${url}`);

  try {
    const run = await runAgentWithUiTool<{ sponsors?: unknown }>({
      token,
      agentId: SCRAPE_EXPERT_ID,
      prompt: EXTRACTION_PROMPT.replace("{URL}", url),
      uiTool: SPONSOR_EXTRACTION_TOOL,
      sessionName: `scrape-${Date.now()}`,
      toolResultMessage: (args) =>
        `Received ${Array.isArray(args?.sponsors) ? args.sponsors.length : 0} sponsors`,
      label: "[Scrape:Agent]",
    });

    const sponsors = run.toolArgs?.sponsors;
    if (!Array.isArray(sponsors)) {
      console.warn(
        `[Scrape:Agent] return_sponsors was not called with a sponsors array. error=${run.error ?? "-"} | Agent said: ${run.text.slice(0, 500)}`,
      );
      throw agentErrorFromResult("Scraper", run);
    }

    // Map the four return_sponsors fields; "" / missing → undefined (stored as NULL)
    const clean = (value: unknown) =>
      typeof value === "string" && value.trim() ? value.trim() : undefined;

    // Partner-only sections are excluded by the prompt; drop any that slip through
    const isPartnerOnly = (tier?: string) =>
      !!tier && /\bpartners?\b/i.test(tier) && !/\bsponsor/i.test(tier);

    // Tiers are stored as their first word only:
    // "Premium Sponsor (Annual Event 2026)" → "Premium", "Title Sponsor" → "Title"
    const firstWord = (tier?: string) =>
      tier?.split(/\s+/)[0].replace(/[^\p{L}\p{N}&+-]+$/u, "") || undefined;

    const byName = new Map<string, ExtractedSponsor>();
    for (const item of sponsors as any[]) {
      const name = clean(item?.name);
      if (!name) continue;
      const rawTier = clean(item.tier);
      if (isPartnerOnly(rawTier)) continue;
      const sponsor: ExtractedSponsor = {
        name,
        tier: firstWord(rawTier),
        logo_url: clean(item.logo_url),
        website_url: clean(item.website_url),
      };

      // One entry per sponsor name; fill in any fields a duplicate adds
      const key = name.toLowerCase();
      const seen = byName.get(key);
      if (!seen) {
        byName.set(key, sponsor);
      } else {
        seen.tier ??= sponsor.tier;
        seen.logo_url ??= sponsor.logo_url;
        seen.website_url ??= sponsor.website_url;
      }
    }
    const extracted = [...byName.values()];

    console.log(`[Scrape:Agent] Parsed ${extracted.length} sponsors`, extracted);
    return extracted;
  } catch (error: any) {
    console.error(`[Scrape:Agent] Failed:`, error?.message);
    throw error instanceof AgentRunError ? error : agentErrorFromException("Scraper", error);
  }
}
