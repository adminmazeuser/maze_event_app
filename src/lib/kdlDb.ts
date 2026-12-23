/**
 * App data access through the Kaman data lake (KDL), via @yoctotta/kaman-sdk.
 *
 * The app has no database connection of its own: every read and write goes
 * to the lake through the SDK client in kamanSdk.ts (KAMAN_API_URL +
 * KAMAN_API_KEY).
 *
 *   Reads  → kaman.queryLake            POST …/query-sql  (one SELECT / WITH-SELECT)
 *   Writes → kaman.insertRows           POST …/tables/{table}/rows
 *            raw.lakes.updateRowsRoute  PATCH …/tables/{table}/rows
 *            raw.lakes.deleteRowsRoute  DELETE …/tables/{table}/rows
 *
 * query-sql takes no bind parameters, so values are written into the SQL as
 * escaped literals by the `sql` template below. Never build SQL by string
 * concatenation: always use `sql`.
 *
 * Values come back as the API sends them: ids and counts as numbers,
 * dates as "YYYY-MM-DD", timestamps as "YYYY-MM-DD HH:MM:SS.mmm" (UTC).
 *
 * There are no transactions: a multi-step write that fails part way leaves
 * the earlier steps applied, so callers order steps to fail safely.
 */

import type { KamanApp } from "@yoctotta/kaman-sdk/app";
import { getKaman, KamanApiError } from "./kamanSdk";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";
const KDL_SCHEMA = process.env.KDL_SCHEMA || "public";

// query-sql caps rows; ask for more than any table here holds.
const QUERY_ROW_LIMIT = 100_000;
// The lake's storage backend sometimes times out acquiring a connection.
const QUERY_ATTEMPTS = 3;

// ============================================================================
// SQL building
// ============================================================================

/** A piece of SQL whose values are already escaped. Build it with `sql`. */
export class Sql {
  constructor(readonly text: string) {}
  toString(): string {
    return this.text;
  }
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Date → "YYYY-MM-DD" (UTC calendar date). */
export function formatDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Date → "YYYY-MM-DD HH:MM:SS.mmm" (UTC), the format the timestamp columns hold. */
export function formatTimestamp(d: Date): string {
  return `${formatDate(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(
    d.getUTCSeconds(),
  )}.${pad(d.getUTCMilliseconds(), 3)}`;
}

function literal(value: unknown): string {
  if (value instanceof Sql) return value.text;
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Cannot use ${value} in SQL`);
    return String(value);
  }
  if (value instanceof Date) return literal(formatTimestamp(value));
  if (Array.isArray(value)) {
    if (value.length === 0) throw new Error("Cannot use an empty list in SQL");
    return value.map(literal).join(", ");
  }
  // Standard SQL string: only the quote needs doubling (backslash is literal).
  return `'${String(value).replace(/'/g, "''")}'`;
}

/**
 * Tagged template that writes each `${value}` as an escaped SQL literal:
 * strings quoted, numbers checked, arrays as comma lists (for IN (...)),
 * Sql fragments inserted as they are.
 */
export function sql(strings: TemplateStringsArray, ...values: unknown[]): Sql {
  let text = strings[0];
  values.forEach((value, i) => {
    text += literal(value) + strings[i + 1];
  });
  return new Sql(text);
}

/** Join SQL fragments (or values, as literals) with a separator. */
export function join(items: unknown[], separator = ", "): Sql {
  return new Sql(items.map(literal).join(separator));
}

/** Empty SQL fragment. */
export const empty = new Sql("");

/** `%term%` for LIKE ... ESCAPE '\', with the term's own % and _ matched literally. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, "\\$&")}%`;
}

const LIKE_ESCAPE = new Sql(`ESCAPE '\\'`);

/** Case-insensitive substring match: `column` contains `term` (% and _ in it match literally). */
export function containsIgnoreCase(column: Sql, term: string): Sql {
  return sql`LOWER(${column}) LIKE LOWER(${likePattern(term)}) ${LIKE_ESCAPE}`;
}

/** Case-insensitive exact match: LOWER(column) = LOWER(value). */
export function equalsIgnoreCase(column: Sql, value: string): Sql {
  return sql`LOWER(${column}) = LOWER(${value})`;
}

// ============================================================================
// SDK calls
// ============================================================================

export class KdlError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "KdlError";
  }
}

/** Run an SDK call as the app (API key), reporting failures as KdlError. */
async function kdl<T>(call: (kaman: KamanApp) => Promise<unknown>): Promise<T> {
  try {
    return (await call(getKaman())) as T;
  } catch (error) {
    if (error instanceof KamanApiError) {
      throw new KdlError(error.message, error.status, error.code, error.body);
    }
    throw error;
  }
}

// Connection trouble in the lake's storage is worth a retry; a bad query is not
// (both come back as backend_error, so look at the message).
const isRetryable = (error: unknown) =>
  error instanceof KdlError &&
  (error.status === 502 ||
    error.status === 503 ||
    error.status === 504 ||
    /timeout|timed out|acquire|connection|temporar/i.test(error.message));

// ============================================================================
// Reads
// ============================================================================

/** Run one SELECT and return its rows as objects. */
export async function query<T = Record<string, any>>(statement: Sql): Promise<T[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      const data = await kdl<{ columns?: string[]; rows?: unknown[][] }>((kaman) =>
        kaman.queryLake(KDL_LAKEHOUSE, KDL_SCHEMA, statement.text, QUERY_ROW_LIMIT),
      );

      const columns = data?.columns ?? [];
      return (data?.rows ?? []).map(
        (row) => Object.fromEntries(columns.map((col, i) => [col, row[i]])) as T,
      );
    } catch (error) {
      if (attempt < QUERY_ATTEMPTS && isRetryable(error)) {
        console.warn(`[KDL] query attempt ${attempt} failed, retrying:`, (error as Error).message);
        await new Promise((r) => setTimeout(r, 300 * attempt));
        continue;
      }
      console.error("[KDL] query failed:", (error as Error).message, "| SQL:", statement.text);
      throw error;
    }
  }
}

/** First row of a SELECT, or null. */
export async function queryOne<T = Record<string, any>>(statement: Sql): Promise<T | null> {
  console.log("=================Query One for duplicate testing==================")
  const tag = "[queryOne]";
  const startTime = Date.now();
  console.log(`${tag} Running statement:`, statement);

  try {
    const rows = await query<T>(statement);
    console.log(`${tag} Query returned ${rows.length} row(s) in ${Date.now() - startTime}ms`);

    const result = rows[0] ?? null;
    console.log(`${tag} Returning:`, result ?? "null (no rows found)");

    return result;
  } catch (error: any) {
    console.error(`${tag} Query FAILED after ${Date.now() - startTime}ms:`, error?.message);
    console.error(`${tag} Error details:`, error);
    throw error; // re-throw so the caller still sees the failure
  }
}

/** Next free id of a table (MAX(id) + 1): the tables have no sequences. */
export async function nextId(table: string): Promise<number> {
  const row = await queryOne<{ next_id: number }>(
    sql`SELECT COALESCE(MAX(id), 0) + 1 AS next_id FROM ${ident(table)}`,
  );
  return Number(row?.next_id ?? 1);
}

/** Names of the tables in the lake schema. */
export async function listTables(): Promise<string[]> {
  const tables = await kdl<{ name?: string }[]>((kaman) => kaman.raw.lakes.listTables(KDL_LAKEHOUSE, KDL_SCHEMA));
  return (Array.isArray(tables) ? tables : []).map((t) => String(t.name));
}

/** Quote a table or column name: foo → "foo". */
export function ident(name: string): Sql {
  return new Sql(`"${name.replace(/"/g, '""')}"`);
}

// ============================================================================
// Writes
// ============================================================================

/** JS value → the value the lake column stores (Dates as UTC timestamp text). */
function toLakeValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (value instanceof Date) return formatTimestamp(value);
  return value;
}

/** Row count from a PATCH ({ changed: n }) or DELETE ({ deleted: n }) response. */
function affectedCount(data: unknown): number {
  if (typeof data === "number") return data;
  if (data && typeof data === "object") {
    for (const key of ["changed", "deleted", "count", "rowsAffected", "rows_affected", "affected", "updated"]) {
      const value = (data as Record<string, unknown>)[key];
      if (typeof value === "number") return value;
    }
  }
  return 0;
}

/** Insert rows. Every row is sent with the same columns (missing → null). */
export async function insertRows(table: string, rows: Record<string, unknown>[]): Promise<void> {
  console.log("=================Insert Rows==================")
  const tag = `[insertRows:${table}]`;
  const startTime = Date.now();
  console.log(`${tag} Called with ${rows.length} row(s)`);

  if (rows.length === 0) {
    console.log(`${tag} No rows to insert, skipping`);
    return;
  }

  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  console.log(`${tag} Columns (${columns.length}):`, columns);

  const values = rows.map((row) => columns.map((col) => toLakeValue(row[col])));
  console.log(`${tag} Converted values:`, values);

  console.log(`${tag} Sending insert to lakehouse:`, {
    lakehouse: KDL_LAKEHOUSE,
    schema: KDL_SCHEMA,
    table,
  });

  try {
   
    const response = await kdl((kaman) =>
      kaman.insertRows(KDL_LAKEHOUSE, KDL_SCHEMA, table, columns, values),
    );
    console.log(`${tag} Lakehouse response:`, response);
    console.log(`${tag} Insert completed in ${Date.now() - startTime}ms`);
  } catch (error: any) {
    console.error(`${tag} Insert FAILED after ${Date.now() - startTime}ms:`, error?.message);
    console.error(`${tag} Error details:`, error);
    throw error; // re-throw so insertWithNextId and the route still see the failure
  }
}

/** Update the rows `where` selects. Undefined values are left unchanged. Returns the row count. */
export async function updateRows(
  table: string,
  set: Record<string, unknown>,
  where: Sql,
): Promise<number> {
  if (!where.text.trim()) throw new Error("updateRows: a WHERE clause is required");
  const entries = Object.entries(set).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return 0;
  const data = await kdl((kaman) =>
    kaman.raw.lakes.updateRowsRoute(KDL_LAKEHOUSE, KDL_SCHEMA, table, {
      set: Object.fromEntries(entries.map(([col, value]) => [col, toLakeValue(value)])),
      where: where.text,
    }),
  );
  return affectedCount(data);
}

/** Delete the rows `where` selects. Returns the row count. */
export async function deleteRows(table: string, where: Sql): Promise<number> {
  if (!where.text.trim()) throw new Error("deleteRows: a WHERE clause is required");
  const data = await kdl((kaman) =>
    kaman.raw.lakes.deleteRowsRoute(KDL_LAKEHOUSE, KDL_SCHEMA, table, { where: where.text }),
  );
  return affectedCount(data);
}

/**
 * Check that rows `firstId` … `firstId + count - 1` are really in `table`.
 * The lake can answer an insert with `{ inserted: n }` and still not keep the
 * rows (seen 2026-12-18 on the external `events` table: no error, no row), so
 * a reported success is not proof. Looks twice, a second apart, in case the
 * row shows up late. Throws a KdlError when rows are missing.
 */
async function assertRowsSaved(table: string, firstId: number, count: number): Promise<void> {
  const lastId = firstId + count - 1;
  for (let attempt = 1; ; attempt++) {
    const row = await queryOne<{ n: number }>(
      sql`SELECT COUNT(*) AS n FROM ${ident(table)} WHERE id BETWEEN ${firstId} AND ${lastId}`,
    );
    const found = Number(row?.n ?? 0);
    if (found >= count) return;
    if (attempt >= 2) {
      console.error(
        `[KDL] INSERT ${table}: the lake reported success but ${found} of ${count} row(s) (id ${firstId}-${lastId}) were saved`,
      );
      throw new KdlError(
        `The data lake accepted the insert into ${table} but did not save it (${found} of ${count} row(s) found)`,
        502,
        "insert_not_saved",
      );
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

/**
 * Insert one row with the next free id and return that id. Without a
 * sequence two requests can pick the same id; the window is one round trip.
 * Throws (KdlError) if the insert fails or the row is not there afterwards,
 * so callers only ever get the id of a saved row.
 */
export async function insertWithNextId(
  table: string,
  row: Record<string, unknown>,
): Promise<number> {
  const id = await nextId(table);
  console.log(`[insertWithNextId] Inserting into ${table} with id ${id}`);

  await insertRows(table, [{ ...row, id }]);
  await assertRowsSaved(table, id, 1);

  console.log(`[insertWithNextId] Inserted into ${table}, id ${id}`);
  return id;
}

/** Insert rows with consecutive new ids; returns the first id. Throws like insertWithNextId. */
export async function insertManyWithNextIds(
  table: string,
  rows: Record<string, unknown>[],
): Promise<number> {
  const firstId = await nextId(table);
  if (rows.length === 0) return firstId;
  await insertRows(
    table,
    rows.map((row, i) => ({ ...row, id: firstId + i })),
  );
  await assertRowsSaved(table, firstId, rows.length);
  return firstId;
}

// ============================================================================
// Input values
// ============================================================================

/** API input → Date (null/'' → null). "YYYY-MM-DD[ HH:MM:SS]" without a zone is read as UTC. */
export function toDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return value;
  const s = String(value).trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? `${s}T00:00:00Z`
    : /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)
      ? `${s.replace(" ", "T")}Z`
      : s;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** API input → "YYYY-MM-DD" for a date column, or null if it isn't a date. */
export function toDateText(value: unknown): string | null {
  const d = toDate(value);
  return d ? formatDate(d) : null;
}

/** Kaman user id → the value stored in user_events.user_id (a number column in the lake). */
export function userIdValue(userId: string | number): number | string {
  const n = Number(userId);
  return Number.isSafeInteger(n) ? n : String(userId);
}
