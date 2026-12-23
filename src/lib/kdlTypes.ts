/**
 * Types and request validation for the KDL management API (/api/kdl/*).
 *
 * Shared by the API routes and the browser form, so this file must stay free
 * of server-only code: no env, no SDK, no Node APIs.
 *
 * Shapes follow the engine's OpenAPI description
 * (GET {KAMAN_API_URL}/api/v1/openapi.json): ColumnDef, CreateTableRequest,
 * AddColumnsBody, InsertRowsBody, UpdateRowsBody, QuerySqlBody, QueryResponse.
 */

/** The column types this app lets you create. The engine also has `bytes`. */
export const KDL_COLUMN_TYPES = [
  "text",
  "int",
  "big_int",
  "float",
  "decimal",
  "bool",
  "date",
  "timestamp",
  "json",
] as const;
export type KdlColumnType = (typeof KDL_COLUMN_TYPES)[number];

/** A column as the engine describes it (OpenAPI `ColumnDef`). */
export interface KdlColumn {
  name: string;
  /** One of KDL_COLUMN_TYPES, or `bytes` on tables made elsewhere. */
  ty: string;
  nullable?: boolean;
}

export interface KdlLake {
  name: string;
  createdAt: string;
}

export interface KdlSchema {
  lake: string;
  name: string;
}

export interface KdlTable {
  lake: string;
  schema: string;
  name: string;
  columns: KdlColumn[];
  kind?: "native" | "external" | "materializedView";
  /** null means "not counted", not "empty". */
  rowCount?: number | null;
  unavailable?: string | null;
  /** Set by this app when a create was queued for approval (protected schema). */
  pendingApproval?: boolean;
}

export interface KdlCapability {
  state: string;
  usable: boolean;
  reason?: string | null;
  defect?: string | null;
}

/** OpenAPI `QueryResponse`: rows are arrays aligned with `columns`. */
export interface KdlQueryResult {
  columns: string[];
  rows: unknown[][];
  totalCount?: number | null;
}

/** Every /api/kdl response is `{ data }` on success or `{ error, code? }`. */
export type KdlApiResponse<T> = { data: T } | { error: string; code?: string };

export const MAX_QUERY_LIMIT = 1000;
export const DEFAULT_QUERY_LIMIT = 100;
export const MAX_INSERT_ROWS = 500;
export const MAX_COLUMNS = 200;
export const MAX_SQL_LENGTH = 20_000;
export const MAX_WHERE_LENGTH = 2_000;

/** A request the API refuses with 400. */
export class KdlValidationError extends Error {}

/** A request that clashes with what exists (409), e.g. a table name in use. */
export class KdlConflictError extends Error {}

function fail(message: string): never {
  throw new KdlValidationError(message);
}

const LAKE_OR_SCHEMA_NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,62}$/;
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/**
 * Columns the platform adds itself: `__kaman_id` on synced tables, and the
 * `_kaman_*` provenance columns. Hidden from the forms and never written.
 */
export function isSystemColumn(name: string): boolean {
  return name.startsWith("__kaman") || name.startsWith("_kaman_");
}

export function lakeOrSchemaName(value: unknown, label: string): string {
  if (typeof value !== "string" || !LAKE_OR_SCHEMA_NAME.test(value.trim())) {
    fail(`${label} must be 1–63 letters, digits, "_" or "-"`);
  }
  return (value as string).trim();
}

/** A table or column name: a plain SQL identifier. */
export function identifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !IDENTIFIER.test(value.trim())) {
    fail(`${label} must start with a letter or "_" and use only letters, digits and "_" (max 63)`);
  }
  const name = (value as string).trim();
  if (isSystemColumn(name)) fail(`${label} "${name}" is reserved by Kaman`);
  return name;
}

/**
 * A name for a new table. The engine reserves the `kdl_` prefix for its own
 * administrative tables and refuses to query any table named that way.
 */
export function newTableName(value: unknown): string {
  const name = identifier(value, "Table name");
  if (/^kdl_/i.test(name)) fail('Table names cannot start with "kdl_": the engine reserves that prefix');
  return name;
}

/** An existing table's name, which may predate the identifier rule. */
export function existingTableName(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > 128 || /[/\\]/.test(value)) {
    fail("table is required");
  }
  return (value as string).trim();
}

/** Validated column definitions for create-table and add-columns. */
export function columnDefs(value: unknown): KdlColumn[] {
  if (!Array.isArray(value) || value.length === 0) fail("columns must be a non-empty array");
  const list = value as unknown[];
  if (list.length > MAX_COLUMNS) fail(`at most ${MAX_COLUMNS} columns`);

  const seen = new Set<string>();
  return list.map((raw, i) => {
    if (!raw || typeof raw !== "object") fail(`columns[${i}] must be an object`);
    const col = raw as Record<string, unknown>;
    const name = identifier(col.name, `columns[${i}].name`);
    const key = name.toLowerCase();
    if (seen.has(key)) fail(`column "${name}" appears twice`);
    seen.add(key);

    const ty = col.ty ?? col.type;
    if (typeof ty !== "string" || !(KDL_COLUMN_TYPES as readonly string[]).includes(ty)) {
      fail(`column "${name}": type must be one of ${KDL_COLUMN_TYPES.join(", ")}`);
    }
    if (col.nullable !== undefined && typeof col.nullable !== "boolean") {
      fail(`column "${name}": nullable must be true or false`);
    }
    return { name, ty: ty as KdlColumnType, nullable: col.nullable !== false };
  });
}

/** A whole number in [min, max], or the fallback when absent. */
export function intParam(value: unknown, label: string, min: number, max: number, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < min || n > max) fail(`${label} must be a whole number from ${min} to ${max}`);
  return n;
}

/**
 * A single read-only statement for query-sql.
 *
 * The engine is the authority (it rejects anything but SELECT / WITH-SELECT
 * with 400). This check only refuses the obvious cases before a round trip.
 */
export function selectSql(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) fail("sql is required");
  const text = (value as string).trim().replace(/;\s*$/, "").trim();
  if (text.length > MAX_SQL_LENGTH) fail(`sql is longer than ${MAX_SQL_LENGTH} characters`);
  if (text.includes(";")) fail("Run one statement at a time (remove the ';')");
  const firstWord = text
    .replace(/^(\s*(--[^\n]*\n|\/\*[\s\S]*?\*\/))*/, "")
    .trimStart()
    .split(/\s|\(/, 1)[0]
    .toUpperCase();
  if (firstWord !== "SELECT" && firstWord !== "WITH") {
    fail("Only SELECT (or WITH … SELECT) queries are allowed here");
  }
  return text;
}

/** The WHERE predicate of an update: required, one expression. */
export function wherePredicate(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) fail("where is required: say which rows to update");
  const text = (value as string).trim().replace(/^where\s+/i, "");
  if (text.length > MAX_WHERE_LENGTH) fail(`where is longer than ${MAX_WHERE_LENGTH} characters`);
  if (text.includes(";")) fail("where must be a single condition (no ';')");
  return text;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/;

/**
 * One value converted to what the column's type needs on the wire.
 * `null`/`undefined` become null when the column allows it.
 */
export function coerceValue(column: KdlColumn, value: unknown, op: "insert" | "update" = "insert"): unknown {
  const label = `column "${column.name}"`;
  if (value === null || value === undefined) {
    if (column.nullable === false) fail(`${label} cannot be empty`);
    return null;
  }

  switch (column.ty) {
    case "text":
      if (typeof value === "string") return value;
      if (typeof value === "number" || typeof value === "boolean") return String(value);
      return fail(`${label} needs text`);

    case "int":
    case "big_int": {
      const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
      if (typeof n !== "number" || !Number.isSafeInteger(n)) return fail(`${label} needs a whole number`);
      if (column.ty === "int" && (n < -2_147_483_648 || n > 2_147_483_647)) {
        return fail(`${label} is out of range for int`);
      }
      return n;
    }

    case "float":
    case "decimal": {
      const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
      if (typeof n !== "number" || !Number.isFinite(n)) return fail(`${label} needs a number`);
      return n;
    }

    case "bool":
      if (typeof value === "boolean") return value;
      if (value === "true" || value === 1 || value === "1") return true;
      if (value === "false" || value === 0 || value === "0") return false;
      return fail(`${label} needs true or false`);

    case "date": {
      // Round-trip, so 2026-02-30 is refused instead of rolling over.
      const parsed = typeof value === "string" && DATE.test(value) ? new Date(`${value}T00:00:00Z`) : null;
      if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
        return fail(`${label} needs a real date as YYYY-MM-DD`);
      }
      return value;
    }

    case "timestamp":
      if (typeof value !== "string" || !TIMESTAMP.test(value.trim()) || Number.isNaN(Date.parse(value))) {
        return fail(`${label} needs a timestamp such as 2026-12-18T10:30:00Z`);
      }
      return value.trim();

    case "json":
      // A string is taken as JSON text, so the form can send what was typed.
      if (typeof value === "string") {
        try {
          return JSON.parse(value);
        } catch {
          return fail(`${label} needs valid JSON`);
        }
      }
      return value;

    case "bytes":
      // The externalKdl runtime (engine 0.2.6) stores `json` columns as
      // bytes. Tested 2026-12-18: it takes JSON text on insert, refuses an
      // object or array (400) and plain text (500), and an update reports
      // `changed: 1` but leaves the value empty. So: JSON text on insert,
      // and no updates until the engine keeps the value.
      if (op === "update") {
        return fail(`${label} is stored as bytes, and updating it would empty the value (engine defect), so it is blocked`);
      }
      if (typeof value === "string") {
        try {
          JSON.parse(value);
        } catch {
          return fail(`${label} is stored as bytes and only accepts JSON text`);
        }
        return value;
      }
      return JSON.stringify(value);

    default:
      return fail(`${label} has type ${column.ty}, which this page cannot write`);
  }
}

function plainObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function writableColumn(columns: Map<string, KdlColumn>, name: string, table: string): KdlColumn {
  const column = columns.get(name);
  if (!column) fail(`table "${table}" has no column "${name}"`);
  if (isSystemColumn(name)) fail(`column "${name}" is managed by Kaman`);
  return column as KdlColumn;
}

/**
 * Row objects turned into the engine's column-aligned batch
 * (OpenAPI `RowBatch`). Columns a row leaves out are sent as null.
 */
export function rowBatch(
  table: KdlTable,
  value: unknown,
): { columns: string[]; rows: unknown[][] } {
  if (!Array.isArray(value) || value.length === 0) fail("rows must be a non-empty array of objects");
  const rows = (value as unknown[]).map((row, i) => plainObject(row, `rows[${i}]`));
  if (rows.length > MAX_INSERT_ROWS) fail(`at most ${MAX_INSERT_ROWS} rows per request`);

  const byName = new Map(table.columns.map((c) => [c.name, c]));
  const used = new Set<string>();
  for (const row of rows) {
    for (const name of Object.keys(row)) {
      writableColumn(byName, name, table.name);
      used.add(name);
    }
  }
  if (used.size === 0) fail("rows have no values");

  // Table order, so the batch reads like the table. A NOT NULL column that
  // no row mentions is still checked: the engine would store null.
  const columns = table.columns.filter(
    (c) => used.has(c.name) || (c.nullable === false && !isSystemColumn(c.name)),
  );
  return {
    columns: columns.map((c) => c.name),
    rows: rows.map((row) => columns.map((c) => coerceValue(c, row[c.name]))),
  };
}

/** The SET map of an update, checked against the table and converted. */
export function setMap(table: KdlTable, value: unknown): Record<string, unknown> {
  const set = plainObject(value, "set");
  const names = Object.keys(set);
  if (names.length === 0) fail("set must name at least one column");
  const byName = new Map(table.columns.map((c) => [c.name, c]));
  return Object.fromEntries(
    names.map((name) => [name, coerceValue(writableColumn(byName, name, table.name), set[name], "update")]),
  );
}
