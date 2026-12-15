import { KamanConnector } from '@yoctotta/kaman-connector';
import { getPgPool, quoteIdent } from './db';

let sharedConnector: KamanConnector | null = null;

/**
 * Get a KamanConnector instance.
 * If a token is provided, returns a new instance configured for that user.
 * Otherwise, returns a shared instance using the API key for server-side operations.
 */
export function getKamanClient(token?: string): KamanConnector {
  const rawBaseUrl = process.env.KAMAN_API_URL;
  console.log("===================kaman base url=================.");
  console.log(rawBaseUrl)
  console.log("===================kaman base url=================.");

  // `KAMAN_API_URL` should point at the Kaman backend (e.g. https://kaman.ai).
  // In some local setups it can be misconfigured to this Next.js app URL
  // (or a relative path), which breaks server-to-server calls.
  const baseUrl =
    rawBaseUrl && /^https?:\/\//i.test(rawBaseUrl)
      ? rawBaseUrl
      : 'https://app32.kaman.ai';
  const apiKey = process.env.KAMAN_API_KEY;

  if (token) {
    // Return a new instance with the user's token
    return patchKdl(
      new KamanConnector({
        baseUrl,
        token,
      }),
      baseUrl,
      `Bearer ${token}`,
    );
  }

  // Return shared instance with API key for server-side operations
  if (!sharedConnector) {
    sharedConnector = patchKdl(
      new KamanConnector({
        baseUrl,
        apiKey,
      }),
      baseUrl,
      `Bearer ${apiKey}`,
    );
  }

  return sharedConnector;
}

/**
 * Check if mock mode is enabled
 */
export function isMockMode(): boolean {
  return process.env.USE_MOCK === 'true';
}

/**
 * The old KDL endpoints (/api/kdl/...) no longer exist on the Kaman backend.
 * patchKdl redirects the SDK's kdl.executeSQL / query / listTables / getTable
 * to the v1 API (/api/v1/lakes/...) and converts the responses back to the
 * old shapes, so existing callers keep working.
 *
 * Differences handled here:
 * - Tables now live in the `public` schema instead of `main`, so `main`
 *   references are rewritten to KDL_SCHEMA.
 * - The v1 backend lowercases unquoted identifiers, so mixed-case column
 *   names are quoted automatically.
 * - query-sql only accepts SELECT / WITH-SELECT. Writes must go through
 *   kdlInsertRows / kdlUpdateRows / kdlDeleteRows below.
 */
const KDL_SCHEMA = process.env.KDL_SCHEMA || 'public';
const MIXED_CASE_COLUMNS = ['isFree', 'linkdinUrl', 'contactEmail'];
// Columns whose name changed in the v1 lake: old name in code → new name in the table.
const COLUMN_RENAMES: Record<string, string> = {
  linkdin_url: 'linkedin_url',
};
const COLUMN_RENAME_RE = new RegExp(
  `(?<!\\bAS\\s+"?)(?<!["\\w])(${Object.keys(COLUMN_RENAMES).join('|')})(?!["\\w])`,
  'gi',
);

function renameColumn(col: string): string {
  return COLUMN_RENAMES[col] ?? col;
}
const MIXED_CASE_RE = new RegExp(`(?<!["\\w])(${MIXED_CASE_COLUMNS.join('|')})(?!["\\w])`, 'g');

function resolveBaseUrl(): string {
  const rawBaseUrl = process.env.KAMAN_API_URL;
  const baseUrl =
    rawBaseUrl && /^https?:\/\//i.test(rawBaseUrl) ? rawBaseUrl : 'https://app32.kaman.ai';
  return baseUrl.replace(/\/$/, '');
}

/** Map the old `main` schema name to the schema the tables now live in. */
export function resolveKdlSchema(schemaName?: string): string {
  return !schemaName || schemaName === 'main' ? KDL_SCHEMA : schemaName;
}

/** Rewrite SQL written for the old backend so it runs on the v1 backend. */
export function rewriteKdlSql(sql: string): string {
  // Renamed columns keep their old name as the result alias (after AS),
  // so callers still read e.g. row.linkdin_url.
  return sql
    .replace(/(^|[^\w."])"?main"?\./g, `$1"${KDL_SCHEMA}".`)
    .replace(MIXED_CASE_RE, '"$1"')
    .replace(COLUMN_RENAME_RE, (m) => renameColumn(m.toLowerCase()));
}

async function kdlRequest(
  authorization: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<any> {
  const res = await fetch(`${resolveBaseUrl()}/api/v1${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: authorization,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await res.text();
  let data: any;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = text;
  }

  if (!res.ok) {
    const err = new Error(data?.error || data?.message || res.statusText) as Error & {
      status: number;
      statusText: string;
      body: unknown;
    };
    err.name = 'KamanApiError';
    err.status = res.status;
    err.statusText = res.statusText;
    err.body = data;
    throw err;
  }

  return data;
}

function authFor(token?: string): string {
  return `Bearer ${token || process.env.KAMAN_API_KEY}`;
}

function tablePath(lakeName: string, schemaName: string | undefined, tableName: string): string {
  return `/lakes/${encodeURIComponent(lakeName)}/schemas/${encodeURIComponent(
    resolveKdlSchema(schemaName),
  )}/tables/${encodeURIComponent(tableName)}`;
}

// ============================================================================
// WRITES
// The lake tables are synced copies of the MAZEEVENT Postgres database
// (sync=on, refresh=6h), so writing to the lake does not store anything.
// Writes go straight to Postgres, then the lake copy is asked to re-sync.
// ============================================================================

function toPgValue(val: unknown): unknown {
  if (val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  return val;
}

function pgTable(schemaName: string | undefined, tableName: string): string {
  return `${quoteIdent(resolveKdlSchema(schemaName))}.${quoteIdent(tableName)}`;
}

// Coalesce re-sync requests per table so a burst of writes triggers one sync.
const pendingSyncs = new Map<string, ReturnType<typeof setTimeout>>();
const SYNC_DEBOUNCE_MS = 2000;

export function requestLakeSync(
  token: string | undefined,
  lakeName: string,
  schemaName: string | undefined,
  tableName: string,
): void {
  const key = `${lakeName}/${resolveKdlSchema(schemaName)}/${tableName}`;
  const existing = pendingSyncs.get(key);
  if (existing) clearTimeout(existing);

  pendingSyncs.set(
    key,
    setTimeout(() => {
      pendingSyncs.delete(key);
      kdlRequest(authFor(token), 'POST', `${tablePath(lakeName, schemaName, tableName)}/sync`)
        .then((run) => console.log(`[KDL] Re-sync requested for ${key}:`, run))
        .catch((error) =>
          console.warn(`[KDL] Re-sync request failed for ${key}:`, error?.status, error?.message),
        );
    }, SYNC_DEBOUNCE_MS),
  );
}

/** INSERT rows into Postgres. */
export async function kdlInsertRows(
  token: string | undefined,
  lakeName: string,
  schemaName: string | undefined,
  tableName: string,
  rows: Record<string, unknown>[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const columns = keys.map((col) => quoteIdent(renameColumn(col)));

  const params: unknown[] = [];
  const valueGroups = rows.map((row) => {
    const placeholders = keys.map((col) => {
      params.push(toPgValue(row[col]));
      return `$${params.length}`;
    });
    return `(${placeholders.join(', ')})`;
  });

  const sql = `INSERT INTO ${pgTable(schemaName, tableName)} (${columns.join(', ')}) VALUES ${valueGroups.join(', ')}`;
  const result = await getPgPool().query(sql, params);
  console.log(`[PG] INSERT ${tableName}: ${result.rowCount} row(s)`);

  requestLakeSync(token, lakeName, schemaName, tableName);
  return result.rowCount ?? 0;
}

/** UPDATE rows in Postgres. Returns how many rows changed. */
export async function kdlUpdateRows(
  token: string | undefined,
  lakeName: string,
  schemaName: string | undefined,
  tableName: string,
  set: Record<string, unknown>,
  where: string,
): Promise<number> {
  if (!where?.trim()) throw new Error('kdlUpdateRows: a WHERE clause is required');
  const entries = Object.entries(set).filter(([, val]) => val !== undefined);
  if (entries.length === 0) return 0;

  const params: unknown[] = [];
  const assignments = entries.map(([col, val]) => {
    params.push(toPgValue(val));
    return `${quoteIdent(renameColumn(col))} = $${params.length}`;
  });

  const sql = `UPDATE ${pgTable(schemaName, tableName)} SET ${assignments.join(', ')} WHERE ${rewriteKdlSql(where)}`;
  const result = await getPgPool().query(sql, params);
  console.log(`[PG] UPDATE ${tableName}: ${result.rowCount} row(s)`);

  requestLakeSync(token, lakeName, schemaName, tableName);
  return result.rowCount ?? 0;
}

/** DELETE rows from Postgres. Returns how many rows were deleted. */
export async function kdlDeleteRows(
  token: string | undefined,
  lakeName: string,
  schemaName: string | undefined,
  tableName: string,
  where: string,
): Promise<number> {
  if (!where?.trim()) throw new Error('kdlDeleteRows: a WHERE clause is required');

  const sql = `DELETE FROM ${pgTable(schemaName, tableName)} WHERE ${rewriteKdlSql(where)}`;
  const result = await getPgPool().query(sql);
  console.log(`[PG] DELETE ${tableName}: ${result.rowCount} row(s)`);

  requestLakeSync(token, lakeName, schemaName, tableName);
  return result.rowCount ?? 0;
}

function patchKdl(connector: KamanConnector, _baseUrl: string, authorization: string): KamanConnector {
  const kdl = connector.kdl as unknown as Record<string, unknown>;

  const executeSQL = async (sql: string, lakeName: string) => {
    const body = await kdlRequest(
      authorization,
      'POST',
      `/lakes/${encodeURIComponent(lakeName)}/schemas/${encodeURIComponent(KDL_SCHEMA)}/query-sql`,
      { sql: rewriteKdlSql(sql) },
    );

    const columns: string[] = body?.columns || [];
    const rows: unknown[][] = body?.rows || [];
    const data = rows.map((row) =>
      Object.fromEntries(columns.map((col, i) => [col, row[i]])),
    );

    return {
      columns,
      data,
      rowCount: body?.totalCount ?? data.length,
    };
  };

  kdl.executeSQL = executeSQL;

  // Same SQL the SDK's kdl.query builds, sent through executeSQL above.
  kdl.query = async (options: {
    lakeName: string;
    schemaName: string;
    tableName: string;
    columns?: string[];
    where?: string;
    orderBy?: string;
    limit?: number;
    offset?: number;
  }) => {
    const { lakeName, schemaName, tableName, columns, where, orderBy, limit, offset } = options;
    const selectCols = columns && columns.length > 0 ? columns.join(', ') : '*';
    let sql = `SELECT ${selectCols} FROM "${resolveKdlSchema(schemaName)}"."${tableName}"`;
    if (where) sql += ` WHERE ${where}`;
    if (orderBy) sql += ` ORDER BY ${orderBy}`;
    if (limit !== undefined) sql += ` LIMIT ${limit}`;
    if (offset !== undefined) sql += ` OFFSET ${offset}`;
    return executeSQL(sql, lakeName);
  };

  // v1 returns { lake, schema, name, columns: [{ name, ty, nullable }] };
  // add the old field names (table_name, schema_name, column type) as well.
  const toLegacyTable = (t: any) => ({
    ...t,
    table_name: t.name,
    schema_name: t.schema,
    columns: (t.columns || []).map((c: any) => ({ ...c, type: c.type ?? c.ty })),
  });

  kdl.listTables = async (lakeName: string, schemaName: string) => {
    const tables = await kdlRequest(
      authorization,
      'GET',
      `/lakes/${encodeURIComponent(lakeName)}/schemas/${encodeURIComponent(
        resolveKdlSchema(schemaName),
      )}/tables`,
    );
    return (Array.isArray(tables) ? tables : []).map(toLegacyTable);
  };

  kdl.getTable = async (lakeName: string, schemaName: string, tableName: string) => {
    const table = await kdlRequest(authorization, 'GET', tablePath(lakeName, schemaName, tableName));
    return toLegacyTable(table);
  };

  return connector;
}
