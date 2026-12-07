/**
 * Direct Postgres access (MAZEEVENT database).
 *
 * Most API routes read and write app data here. Sign-up, sign-in and the
 * subscriber APIs still use the Kaman data lake (see kaman.ts).
 */

import { Pool, types } from "pg";

declare global {
  // Reuse one pool across Next.js dev hot reloads
  var __mazeEventsPgPool: Pool | undefined;
}

// Return values in the same shape the Kaman lake did:
// dates/timestamps as plain strings (no timezone shifting), counts and
// numerics as numbers.
const typeParsers: Record<number, (value: string) => unknown> = {
  20: (v) => Number(v), // int8 / bigint (e.g. COUNT(*))
  1700: (v) => Number(v), // numeric
  1082: (v) => v, // date
  1114: (v) => v, // timestamp
  1184: (v) => v, // timestamptz
};

export function getPgPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Add the Postgres connection string for the MAZEEVENT database to .env",
    );
  }

  if (!globalThis.__mazeEventsPgPool) {
    globalThis.__mazeEventsPgPool = new Pool({
      connectionString,
      max: 5,
      ssl:
        process.env.DATABASE_SSL === "false"
          ? false
          : { rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== "false" },
      types: {
        getTypeParser: ((oid: number, format?: string) =>
          typeParsers[oid] ?? types.getTypeParser(oid, format as any)) as any,
      },
    });
  }

  return globalThis.__mazeEventsPgPool;
}

/** Quote a Postgres identifier: foo → "foo", a"b → "a""b" */
export function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

// ============================================================================
// SQL compatibility
// The route SQL was written for the Kaman lake. In Postgres the tables live in
// the `public` schema, mixed-case columns must be quoted, and
// sponsor_profile.linkdin_url is called linkedin_url.
// ============================================================================

const PG_SCHEMA = process.env.PG_SCHEMA || "public";
const MIXED_CASE_COLUMNS = ["isFree", "linkdinUrl", "contactEmail"];
const MIXED_CASE_RE = new RegExp(`(?<!["\\w])(${MIXED_CASE_COLUMNS.join("|")})(?!["\\w])`, "g");
const COLUMN_RENAMES: Record<string, string> = { linkdin_url: "linkedin_url" };
// Renamed columns keep their old name when used as an alias (after AS),
// so callers still read e.g. row.linkdin_url.
const COLUMN_RENAME_RE = new RegExp(
  `(?<!\\bAS\\s+"?)(?<!["\\w])(${Object.keys(COLUMN_RENAMES).join("|")})(?!["\\w])`,
  "gi",
);

function renameColumn(col: string): string {
  return COLUMN_RENAMES[col] ?? col;
}

function resolveSchema(schemaName?: string): string {
  return !schemaName || schemaName === "main" ? PG_SCHEMA : schemaName;
}

/** Rewrite SQL written for the Kaman lake so it runs on Postgres. */
export function toPgSql(sql: string): string {
  return sql
    .replace(/(^|[^\w."])"?main"?\./g, `$1"${PG_SCHEMA}".`)
    .replace(MIXED_CASE_RE, '"$1"')
    .replace(COLUMN_RENAME_RE, (m) => renameColumn(m.toLowerCase()));
}

function pgTable(schemaName: string | undefined, tableName: string): string {
  return `${quoteIdent(resolveSchema(schemaName))}.${quoteIdent(tableName)}`;
}

function toPgValue(val: unknown): unknown {
  if (val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  return val;
}

type Row = Record<string, unknown>;
type QueryResult = { columns: string[]; data: Row[]; rowCount: number };

// ============================================================================
// Drop-in for kaman.kdl.executeSQL / kaman.kdl.query (same result shape)
// ============================================================================

export const pgDb = {
  /** Run a SQL statement. `_lakeName` is accepted for call compatibility only. */
  async executeSQL(sql: string, _lakeName?: string): Promise<QueryResult> {
    const result = await getPgPool().query(toPgSql(sql));
    const columns = (result.fields || []).map((f) => f.name);
    const data = (result.rows || []) as Row[];
    return { columns, data, rowCount: data.length || result.rowCount || 0 };
  },

  /** SELECT from one table, same options as kaman.kdl.query. */
  async query(options: {
    lakeName?: string;
    schemaName?: string;
    tableName: string;
    columns?: string[];
    where?: string;
    orderBy?: string;
    limit?: number;
    offset?: number;
  }): Promise<QueryResult> {
    const { schemaName, tableName, columns, where, orderBy, limit, offset } = options;
    const selectCols = columns && columns.length > 0 ? columns.join(", ") : "*";
    let sql = `SELECT ${selectCols} FROM ${pgTable(schemaName, tableName)}`;
    if (where) sql += ` WHERE ${where}`;
    if (orderBy) sql += ` ORDER BY ${orderBy}`;
    if (limit !== undefined) sql += ` LIMIT ${Number(limit)}`;
    if (offset !== undefined) sql += ` OFFSET ${Number(offset)}`;
    return pgDb.executeSQL(sql);
  },
};

// ============================================================================
// Drop-ins for the lib/kdl.ts helpers (same arguments; `token` and the lake
// name are accepted for call compatibility and ignored)
// ============================================================================

export async function pgExecuteSQL<T = Row>(_token: string | undefined, sql: string): Promise<{ data: T[] }> {
  const result = await pgDb.executeSQL(sql);
  return { data: result.data as T[] };
}

/** INSERT rows. Throws on error; returns how many rows were inserted. */
export async function pgInsertRows(
  _token: string | undefined,
  _lakeName: string,
  schemaName: string | undefined,
  tableName: string,
  rows: Row[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const params: unknown[] = [];
  const valueGroups = rows.map(
    (row) =>
      `(${keys
        .map((col) => {
          params.push(toPgValue(row[col]));
          return `$${params.length}`;
        })
        .join(", ")})`,
  );
  const sql = `INSERT INTO ${pgTable(schemaName, tableName)} (${keys
    .map((col) => quoteIdent(renameColumn(col)))
    .join(", ")}) VALUES ${valueGroups.join(", ")}`;
  const result = await getPgPool().query(sql, params);
  console.log(`[PG] INSERT ${tableName}: ${result.rowCount} row(s)`);
  return result.rowCount ?? 0;
}

/** UPDATE rows matching `where`. Throws on error; returns how many rows changed. */
export async function pgUpdateRows(
  _token: string | undefined,
  _lakeName: string,
  schemaName: string | undefined,
  tableName: string,
  set: Row,
  where: string,
): Promise<number> {
  if (!where?.trim()) throw new Error("pgUpdateRows: a WHERE clause is required");
  const entries = Object.entries(set).filter(([, val]) => val !== undefined);
  if (entries.length === 0) return 0;
  const params: unknown[] = [];
  const assignments = entries.map(([col, val]) => {
    params.push(toPgValue(val));
    return `${quoteIdent(renameColumn(col))} = $${params.length}`;
  });
  const sql = `UPDATE ${pgTable(schemaName, tableName)} SET ${assignments.join(", ")} WHERE ${toPgSql(where)}`;
  const result = await getPgPool().query(sql, params);
  console.log(`[PG] UPDATE ${tableName}: ${result.rowCount} row(s)`);
  return result.rowCount ?? 0;
}

/** DELETE rows matching `where`. Throws on error; returns how many rows were deleted. */
export async function pgDeleteRows(
  _token: string | undefined,
  _lakeName: string,
  schemaName: string | undefined,
  tableName: string,
  where: string,
): Promise<number> {
  if (!where?.trim()) throw new Error("pgDeleteRows: a WHERE clause is required");
  const result = await getPgPool().query(
    `DELETE FROM ${pgTable(schemaName, tableName)} WHERE ${toPgSql(where)}`,
  );
  console.log(`[PG] DELETE ${tableName}: ${result.rowCount} row(s)`);
  return result.rowCount ?? 0;
}

/** Same as insertIntoKDL: returns true if at least one row was inserted. */
export async function pgInsert(
  token: string | undefined,
  tableName: string,
  data: Row[],
  schemaName: string = "main",
): Promise<boolean> {
  if (data.length === 0) return true;
  let successCount = 0;
  // One row at a time so one bad row doesn't fail the rest.
  for (const row of data) {
    try {
      successCount += await pgInsertRows(token, "", schemaName, tableName, [row]);
    } catch (error: any) {
      console.error(`[PG] INSERT ${tableName} FAILED:`, error?.message, row);
    }
  }
  return successCount > 0;
}

/** Same as updateInKDL: returns false on error. */
export async function pgUpdate(
  token: string | undefined,
  tableName: string,
  data: Row,
  whereClause: string,
  schemaName: string = "main",
): Promise<boolean> {
  try {
    await pgUpdateRows(token, "", schemaName, tableName, data, whereClause);
    return true;
  } catch (error: any) {
    console.error(`[PG] UPDATE ${tableName} FAILED:`, error?.message);
    return false;
  }
}

/** Same as deleteFromKDL: returns false on error. */
export async function pgDelete(
  token: string | undefined,
  tableName: string,
  whereClause: string,
  schemaName: string = "main",
): Promise<boolean> {
  try {
    await pgDeleteRows(token, "", schemaName, tableName, whereClause);
    return true;
  } catch (error: any) {
    console.error(`[PG] DELETE ${tableName} FAILED:`, error?.message);
    return false;
  }
}

/** Same as getLastInsertedRow: the row with the highest id, or null. */
export async function pgGetLastInsertedRow(
  _token: string | undefined,
  _databaseName: string,
  tableName: string,
  schemaName: string = "main",
): Promise<Row | null> {
  try {
    const result = await pgDb.query({ schemaName, tableName, orderBy: "id DESC", limit: 1 });
    return result.data[0] ?? null;
  } catch (error: any) {
    console.error(`[PG] getLastInsertedRow ${tableName} FAILED:`, error?.message);
    return null;
  }
}

/** Same as tableExists. */
export async function pgTableExists(
  _token: string | undefined,
  schemaName: string,
  tableName: string,
): Promise<boolean> {
  try {
    const result = await getPgPool().query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = $2`,
      [resolveSchema(schemaName), tableName],
    );
    return (result.rowCount ?? 0) > 0;
  } catch (error: any) {
    console.error(`[PG] tableExists ${tableName} FAILED:`, error?.message);
    return false;
  }
}

type TableDef = {
  schema_name: string;
  table_name: string;
  columns: { name: string; type: string; nullable?: boolean }[];
};

/** Same as createTable: CREATE TABLE IF NOT EXISTS from a lib/kdl.ts table definition. */
export async function pgCreateTable(_token: string | undefined, table: TableDef): Promise<boolean> {
  try {
    const columnDefs = table.columns
      .map((col) => `  ${quoteIdent(renameColumn(col.name))} ${col.type}${col.nullable === false ? " NOT NULL" : ""}`)
      .join(",\n");
    await getPgPool().query(
      `CREATE TABLE IF NOT EXISTS ${pgTable(table.schema_name, table.table_name)} (\n${columnDefs}\n)`,
    );
    console.log(`[PG] Created table ${table.table_name}`);
    return true;
  } catch (error: any) {
    console.error(`[PG] createTable ${table.table_name} FAILED:`, error?.message);
    return false;
  }
}

/** Same as initializeKDLTables, without the column-level schema sync. */
export async function pgInitializeTables(
  token: string | undefined,
  tables: TableDef[],
): Promise<{ success: boolean; created: string[]; existing: string[]; errors: string[] }> {
  const created: string[] = [];
  const existing: string[] = [];
  const errors: string[] = [];
  for (const table of tables) {
    const fullName = `${table.schema_name}.${table.table_name}`;
    if (await pgTableExists(token, table.schema_name, table.table_name)) {
      existing.push(fullName);
    } else if (await pgCreateTable(token, table)) {
      created.push(fullName);
    } else {
      errors.push(fullName);
    }
  }
  return { success: errors.length === 0, created, existing, errors };
}

/**
 * Same purpose as syncTableSchema in lib/kdl.ts, but only adds columns that
 * are missing (never changes or drops existing ones).
 */
export async function pgSyncTableSchema(_token: string | undefined, table: TableDef): Promise<boolean> {
  try {
    for (const col of table.columns) {
      await getPgPool().query(
        `ALTER TABLE ${pgTable(table.schema_name, table.table_name)} ADD COLUMN IF NOT EXISTS ${quoteIdent(
          renameColumn(col.name),
        )} ${col.type}`,
      );
    }
    return true;
  } catch (error: any) {
    console.error(`[PG] syncTableSchema ${table.table_name} FAILED:`, error?.message);
    return false;
  }
}

/** Quote a value as an SQL string literal: abc → 'abc', O'Neil → 'O''Neil' */
export function sqlText(value: unknown): string {
  return `'${String(value ?? "").replace(/'/g, "''")}'`;
}
