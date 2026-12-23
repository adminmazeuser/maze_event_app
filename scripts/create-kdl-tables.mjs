#!/usr/bin/env node
/**
 * Create the app's tables in the Kaman data lake (KDL).
 *
 *   node scripts/create-kdl-tables.mjs            create what is missing
 *   node scripts/create-kdl-tables.mjs --dry-run  only show what it would do
 *   yarn kdl:create-tables                        same as the first line
 *
 * Options: --lake <name> (default KDL_LAKEHOUSE or "mazeevents"),
 *          --schema <name> (default KDL_SCHEMA or "public").
 *
 * Reads KAMAN_API_URL and KAMAN_API_KEY from .env / .env.local, like the app.
 *
 * It only ever ADDS: it creates the lake, the schema and each table when they
 * are missing, and adds a column listed below that an existing table lacks.
 * It never changes or drops a column, never touches data. Safe to run again.
 *
 * New column in an existing table: add it to the table's list below and run
 * the script (try --dry-run first). It is added through
 * POST …/tables/{table}/columns as a nullable column, so existing rows get
 * NULL. It is not added when:
 *   - the table is external (synced from Postgres): add the column in Postgres
 *     and let the sync bring it over;
 *   - the engine says altering tables is not usable (GET /kdl/capabilities).
 * Before adding, it shows what else uses the table (GET …/tables/{t}/impact).
 * Engine defect (re-tested 2026-12-21): after a column is added, an UPDATE
 * that sets it on a row that existed BEFORE the add fails with 500 ("pgwire
 * exec: connection closed"). Rows inserted after the add update fine, and
 * inserting into the new column works. So on a table with data, the app can
 * write the new column for new rows but not edit it on old rows.
 * A column that differs only in type is reported, not changed (no ALTER TYPE).
 *
 * Tables are created as native lake tables (the lake is their only store),
 * through the engine's v1 API (POST /lakes/{lake}/schemas/{schema}/tables).
 * The old src/lib/kdl.ts initializeKDLTables cannot do this any more: it
 * sends CREATE TABLE as SQL, and the v1 query endpoint only accepts SELECT.
 *
 * The columns below match the app's tables in the lake as of 2026-12-21.
 * Dates and timestamps are text, as the app's data layer (src/lib/kdlDb.ts)
 * writes them. Keep this list in step when a table gains a column.
 */
import nextEnv from "@next/env";
import { KamanApp, KamanApiError } from "@yoctotta/kaman-sdk/app";

const TABLES = {
  event_series: [
    ["id", "big_int"], ["name", "text"], ["website_url", "text"], ["description", "text"],
    ["created_at", "text"], ["updated_at", "text"],
  ],
  events: [
    ["id", "big_int"], ["name", "text"], ["description", "text"], ["start_date", "text"],
    ["end_date", "text"], ["location", "text"], ["sponsors_portal_link", "text"],
    ["isFree", "bool"], ["status", "text"], ["created_at", "text"], ["series_id", "big_int"],
    ["edition_year", "big_int"],
  ],
  sponsors: [
    ["id", "big_int"], ["event_id", "big_int"], ["name", "text"], ["logo_url", "text"],
    ["tier", "text"], ["website_url", "text"], ["changed", "bool"], ["linkdinUrl", "text"],
    ["contactEmail", "text"], ["auto_refresh", "bool"], ["description", "text"],
    ["mapped_sponsor_name", "text"], ["created_at", "text"], ["updated_at", "text"],
  ],
  sponsor_profile: [
    ["id", "big_int"], ["sponsor_id", "big_int"], ["linkedin_url", "text"], ["email", "text"],
    ["website_url", "text"], ["contact_number", "text"], ["created_at", "text"],
    ["updated_at", "text"], ["description", "text"], ["sponsor_name", "text"],
  ],
  sponsor_mappings: [
    ["id", "big_int"], ["received_sponsor_id", "big_int"], ["mapped_sponsor_id", "big_int"],
    ["received_name", "text"], ["mapped_name", "text"], ["created_at", "text"],
    ["updated_at", "text"],
  ],
  tiers: [
    ["id", "big_int"], ["tier_name", "text"], ["monetary_value", "float"], ["created_at", "text"],
    ["updated_at", "text"], ["rank", "big_int"],
  ],
  mapping_tier_name: [
    ["id", "big_int"], ["found_name", "text"], ["tier_id", "big_int"], ["created_at", "text"],
  ],
  scrape_logs: [
    ["id", "big_int"], ["event_id", "big_int"], ["scraped_at", "text"],
    ["changes_detected", "bool"], ["summary", "text"], ["sponsors_found", "big_int"],
  ],
  user_events: [
    ["id", "big_int"], ["user_id", "text"], ["event_id", "big_int"], ["subscribed_at", "text"],
  ],
};

// ---------------------------------------------------------------------------

function option(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

nextEnv.loadEnvConfig(process.cwd(), false, { info() {}, error: console.error });

const dryRun = process.argv.includes("--dry-run");
const lake = process.env.KDL_LAKEHOUSE || "the_maze_events";
const schema = option("schema") || process.env.KDL_SCHEMA || "public";
const baseUrl = process.env.KAMAN_API_URL?.trim().replace(/\/+$/, "");
const token = process.env.KAMAN_API_KEY?.trim();

if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) fail("KAMAN_API_URL is not set (https://…) in .env");
if (!token) fail("KAMAN_API_KEY is not set in .env");

const kaman = new KamanApp({ baseUrl, token }).raw;

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}

function explain(error) {
  if (error instanceof KamanApiError) {
    if (error.status === 401) return "Kaman did not accept KAMAN_API_KEY (401)";
    if (error.status === 403) return "KAMAN_API_KEY may not change this lake (403)";
    return `${error.status} ${error.message}`;
  }
  return error?.message || String(error);
}

const isNotFound = (error) => error instanceof KamanApiError && error.status === 404;

// Columns the engine adds itself (e.g. __kaman_id); never compared or added.
const isSystemColumn = (name) => /^_{1,2}kaman/i.test(name);

/** Whether the engine allows adding columns; the reason when it does not. */
async function alterTableSupport() {
  try {
    const caps = await kaman.lakes.kdlCapabilities();
    const cap = caps?.alterTable;
    if (!cap) return { usable: false, reason: "the engine does not report an alterTable capability" };
    return { usable: cap.usable === true, reason: cap.reason || cap.state };
  } catch (error) {
    return { usable: false, reason: `could not read capabilities: ${explain(error)}` };
  }
}

/** One line per thing that uses the table (agents, syncs, lineage). */
async function describeImpact(table) {
  try {
    const impact = await kaman.lakes.tableImpact(lake, schema, table);
    const consumers = impact?.consumers ?? [];
    if (consumers.length === 0) return ["nothing else uses this table"];
    return consumers.map((c) => `used by ${c.kind} "${c.name ?? c.id}"${c.detail ? `: ${c.detail}` : ""}`);
  } catch (error) {
    return [`could not read impact: ${explain(error)}`];
  }
}

/**
 * Add the columns of `wanted` that the existing table lacks. Returns
 * { added, failed } counts. External tables and type differences are only
 * reported.
 */
async function addMissingColumns(name, kind, wanted, alter) {
  const table = await kaman.lakes.getTable(lake, schema, name);
  const current = new Map(
    (table?.columns ?? []).map((c) => [String(c.name).toLowerCase(), c.ty ?? c.type]),
  );

  const missing = wanted.filter(([col]) => !current.has(col.toLowerCase()));
  for (const [col, ty] of wanted) {
    const have = current.get(col.toLowerCase());
    if (have && String(have).toLowerCase() !== ty) {
      console.log(`  ! ${name}.${col} is ${have} in the lake, ${ty} here: types are not changed`);
    }
  }
  const listed = new Set(wanted.map(([col]) => col.toLowerCase()));
  const extra = [...current.keys()].filter((col) => !listed.has(col) && !isSystemColumn(col));
  if (extra.length) console.log(`  · ${name} also has ${extra.join(", ")} (not in this script, left as is)`);

  if (missing.length === 0) {
    console.log(`✓ ${name} exists (${kind}), columns up to date`);
    return { added: 0, failed: 0 };
  }

  const names = missing.map(([col, ty]) => `${col} ${ty}`).join(", ");
  if (kind === "external") {
    console.log(`! ${name} is external (synced from its source): add ${names} in the source database, not here`);
    return { added: 0, failed: 0 };
  }
  if (!alter.usable) {
    console.log(`✗ ${name} needs ${names}, but the engine cannot add columns: ${alter.reason}`);
    return { added: 0, failed: 1 };
  }

  for (const line of await describeImpact(name)) console.log(`  · ${line}`);
  if (dryRun) {
    console.log(`+ would add to ${name}: ${names}`);
    return { added: 0, failed: 0 };
  }
  try {
    await kaman.lakes.addColumnsRoute(lake, schema, name, {
      columns: missing.map(([col, ty]) => ({ name: col, ty, nullable: true })),
    });
    console.log(`+ added to ${name}: ${names}`);
    return { added: missing.length, failed: 0 };
  } catch (error) {
    console.error(`✗ ${name}: could not add ${names}: ${explain(error)}`);
    return { added: 0, failed: 1 };
  }
}

async function exists(get) {
  try {
    await get();
    return true;
  } catch (error) {
    if (isNotFound(error)) return false;
    throw error;
  }
}

async function main() {


  console.log("=====================Create KDL ===================");
  
  console.log(`Kaman: ${baseUrl}  lake: ${lake}  schema: ${schema}${dryRun ? "  (dry run)" : ""}\n`);

  // 1. Lake
  if (await exists(() => kaman.lakes.getLake(lake))) {
    console.log(`✓ lake ${lake} exists`);
  } else if (dryRun) {
    console.log(`+ would create lake ${lake}`);
  } else {
    await kaman.lakes.createLake({ name: lake });
    console.log(`+ created lake ${lake}`);
  }

  // 2. Schema (a lake that does not exist yet has none)
  const schemas = dryRun && !(await exists(() => kaman.lakes.getLake(lake)))
    ? []
    : await kaman.lakes.listSchemas(lake);
  const schemaNames = (Array.isArray(schemas) ? schemas : []).map((s) => (typeof s === "string" ? s : s.name));
  if (schemaNames.includes(schema)) {
    console.log(`✓ schema ${schema} exists`);
  } else if (dryRun) {
    console.log(`+ would create schema ${schema}`);
  } else {
    await kaman.lakes.createSchema(lake, { name: schema });
    console.log(`+ created schema ${schema}`);
  }

  // 3. Tables
  const present = new Map();
  if (schemaNames.includes(schema)) {
    for (const t of await kaman.lakes.listTables(lake, schema)) present.set(t.name, t.kind);
  }

  let created = 0;
  let added = 0;
  let failed = 0;
  let alter; // the engine's alterTable capability, read once
  for (const [name, cols] of Object.entries(TABLES)) {
    if (present.has(name)) {
      alter ??= await alterTableSupport();
      const result = await addMissingColumns(name, present.get(name), cols, alter);
      added += result.added;
      failed += result.failed;
      continue;
    }
    if (dryRun) {
      console.log(`+ would create ${name} (${cols.length} columns)`);
      continue;
    }
    try {
      const result = await kaman.lakes.createTable(lake, schema, {
        name,
        columns: cols.map(([colName, ty]) => ({ name: colName, ty, nullable: colName !== "id" })),
      });
      console.log("====================Result=================")
      console.log(result)
      console.log("====================Result=================")

      console.log(`+ created ${name} (${cols.length} columns)`);
      created++;
    } catch (error) {
      console.error(`✗ ${name}: ${explain(error)}`);
      failed++;
    }
  }

  console.log(
    `\n${dryRun ? "Dry run, nothing changed." : `${created} table(s) created, ${added} column(s) added, ${failed} failed.`}`,
  );
  if (added > 0) {
    console.log(
      "Note: the engine cannot UPDATE an added column on rows that existed before it was added (500); new rows are fine.",
    );
  }
  if (failed > 0) process.exit(1);
}

main().catch((error) => fail(explain(error)));
