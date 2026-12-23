import "server-only";
import { KamanApiError, type KamanApp } from "@yoctotta/kaman-sdk/app";
import {
  KdlConflictError,
  KdlValidationError,
  rowBatch,
  setMap,
  type KdlCapability,
  type KdlColumn,
  type KdlLake,
  type KdlQueryResult,
  type KdlSchema,
  type KdlTable,
} from "./kdlTypes";

/**
 * KDL operations through @yoctotta/kaman-sdk.
 *
 * Each function takes the client to act with (see kamanSdk.ts), so a route
 * runs them as the signed-in user. Arguments are expected to be validated
 * already (kdlTypes.ts); values are checked against the table here.
 *
 * Request and response shapes are the engine's (GET /api/v1/openapi.json).
 * The SDK's generated methods are typed `unknown`, hence the casts.
 */

// ── Lakes ───────────────────────────────────────────────────────────────────

export async function listLakes(kaman: KamanApp): Promise<KdlLake[]> {
  return ((await kaman.raw.lakes.listLakes()) as KdlLake[]) ?? [];
}

export async function listSchemas(kaman: KamanApp, lake: string): Promise<KdlSchema[]> {
  return ((await kaman.raw.lakes.listSchemas(lake)) as KdlSchema[]) ?? [];
}

/** What the KDL runtime supports (runtime-wide, not per lake). */
export async function getCapabilities(kaman: KamanApp): Promise<Record<string, unknown>> {
  return (await kaman.raw.lakes.kdlCapabilities()) as Record<string, unknown>;
}

/** Every table in every lake the caller can read, with its columns. */
export async function getCatalog(kaman: KamanApp): Promise<unknown[]> {
  return ((await kaman.raw.lakes.kdlCatalog()) as unknown[]) ?? [];
}

// ── Tables (DDL) ────────────────────────────────────────────────────────────

export async function listTables(kaman: KamanApp, lake: string, schema: string): Promise<KdlTable[]> {
  return ((await kaman.raw.lakes.listTables(lake, schema)) as KdlTable[]) ?? [];
}

export async function getTable(kaman: KamanApp, lake: string, schema: string, table: string): Promise<KdlTable> {
  return (await kaman.raw.lakes.getTable(lake, schema, table)) as KdlTable;
}

/**
 * POST …/tables (204). Returns the table as the engine now describes it.
 * In a protected schema the engine queues the create for approval instead,
 * so the table does not exist yet: that comes back as `pendingApproval`.
 */
export async function createTable(
  kaman: KamanApp,
  lake: string,
  schema: string,
  input: { name: string; columns: KdlColumn[]; claimOwner?: boolean },
): Promise<KdlTable> {
  // The engine answers a duplicate name with a 500, so check first.
  const existing = await getTable(kaman, lake, schema, input.name).catch((error) => {
    if (error instanceof KamanApiError && error.status === 404) return null;
    throw error;
  });
  if (existing) throw new KdlConflictError(`Table ${schema}.${input.name} already exists`);

  await kaman.raw.lakes.createTable(lake, schema, {
    name: input.name,
    columns: input.columns,
    ...(input.claimOwner ? { claimOwner: true } : {}),
  });
  try {
    return await getTable(kaman, lake, schema, input.name);
  } catch (error) {
    if (error instanceof KamanApiError && error.status === 404) {
      return { lake, schema, name: input.name, columns: input.columns, pendingApproval: true };
    }
    throw error;
  }
}

/**
 * POST …/tables/{table}/columns (204). Refused up front when the runtime
 * reports `alterTable` as unusable, with the runtime's own reason.
 */
export async function addColumns(
  kaman: KamanApp,
  lake: string,
  schema: string,
  table: string,
  columns: KdlColumn[],
): Promise<KdlTable> {
  const alterTable = (await getCapabilities(kaman)).alterTable as KdlCapability | undefined;
  if (alterTable && !alterTable.usable) {
    throw new KdlValidationError(alterTable.reason || "This KDL runtime cannot add columns");
  }
  await kaman.raw.lakes.addColumnsRoute(lake, schema, table, { columns });
  return getTable(kaman, lake, schema, table);
}

// ── Rows (DML) ──────────────────────────────────────────────────────────────

/** Read a table page through the typed query route (no SQL). */
export async function readRows(
  kaman: KamanApp,
  lake: string,
  schema: string,
  table: string,
  page: { limit: number; offset: number },
): Promise<KdlQueryResult> {
  return (await kaman.raw.lakes.queryTable(lake, schema, table, {
    limit: page.limit,
    offset: page.offset,
    includeTotal: true,
  })) as KdlQueryResult;
}

/**
 * Insert row objects. Values are checked and converted against the table's
 * column types first. The OpenAPI spec says 204 with no body, but native
 * tables answer `{ inserted: n }`; without it, the count is the rows sent.
 */
export async function insertRows(
  kaman: KamanApp,
  lake: string,
  schema: string,
  table: string,
  rows: unknown,
): Promise<{ inserted: number }> {
  const definition = await getTable(kaman, lake, schema, table);
  const batch = rowBatch(definition, rows);
  const res = (await kaman.insertRows(lake, schema, table, batch.columns, batch.rows)) as
    | { inserted?: number }
    | undefined;
  return { inserted: Number(res?.inserted ?? batch.rows.length) };
}

/**
 * PATCH …/tables/{table}/rows: set columns on the rows `where` selects.
 * `where` is a SQL predicate the engine evaluates; it is required.
 * The engine answers `{ "changed": n }`.
 */
export async function updateRows(
  kaman: KamanApp,
  lake: string,
  schema: string,
  table: string,
  set: unknown,
  where: string,
): Promise<{ changed: number }> {
  const definition = await getTable(kaman, lake, schema, table);
  const values = setMap(definition, set);
  const res = (await kaman.raw.lakes.updateRowsRoute(lake, schema, table, { set: values, where })) as
    | { changed?: number }
    | undefined;
  return { changed: Number(res?.changed ?? 0) };
}

// ── Read-only SQL ───────────────────────────────────────────────────────────

/**
 * POST …/query-sql. The engine accepts only SELECT / WITH-SELECT and applies
 * the caller's row-level security and column masks.
 */
export async function runSelect(
  kaman: KamanApp,
  lake: string,
  schema: string,
  sql: string,
  limit: number,
): Promise<KdlQueryResult> {
  return (await kaman.queryLake(lake, schema, sql, limit)) as KdlQueryResult;
}
