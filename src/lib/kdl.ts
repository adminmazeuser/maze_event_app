/**
 * KDL (Kaman Data Lake) Integration
 *
 * Uses the kaman-connector KDL client which supports any SQL.
 * Creates and manages tables in the shipgpt lakehouse.
 */

import { getKamanClient } from "./kaman";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

interface ColumnDefinition {
  name: string;
  type: string;
  nullable?: boolean;
  description?: string;
}

interface TableDefinition {
  schema_name: string;
  table_name: string;
  columns: ColumnDefinition[];
  table_description?: string;
}

interface ExistingColumn {
  name: string;
  type: string;
  nullable?: boolean;
}

type SQLPrimitive = string | number | boolean | Date | null | undefined;
type SQLRow = Record<string, SQLPrimitive>;

// Table definitions for ShipGPT
export const TABLES: TableDefinition[] = [
  {
    schema_name: "main",
    table_name: "users",
    table_description: "User accounts",
    columns: [
      {
        name: "id",
        type: "INTEGER",
        nullable: false,
        description: "User identifier",
      },
      {
        name: "email",
        type: "VARCHAR",
        nullable: false,
        description: "User email",
      },
      {
        name: "password",
        type: "VARCHAR",
        nullable: false,
        description: "User password",
      },
      {
        name: "password",
        type: "VARCHAR",
        nullable: false,
        description: "User password",
      },
      {
        name: "userRole",
        type: "VARCHAR",
        nullable: false,
        description: "User role",
      },
      {
        name: "created_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Creation timestamp",
      },
      {
        name: "updated_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Update timestamp",
      },
    ],
  },
  {
    schema_name: "main",
    table_name: "events",
    table_description: "Event details",
    columns: [
      {
        name: "id",
        type: "INTEGER",
        nullable: false,
        description: "Event identifier",
      },
      {
        name: "name",
        type: "VARCHAR",
        nullable: false,
        description: "Event name",
      },
      {
        name: "description",
        type: "TEXT",
        nullable: true,
        description: "Event description",
      },
      {
        name: "start_date",
        type: "DATE",
        nullable: false,
        description: "Event start date",
      },
      {
        name: "end_date",
        type: "DATE",
        nullable: false,
        description: "Event end date",
      },
      {
        name: "location",
        type: "VARCHAR",
        nullable: true,
        description: "Event location",
      },
      {
        name: "sponsors_portal_link",
        type: "VARCHAR",
        nullable: true,
        description: "Link to the sponsors portal",
      },
      {
        name: "isFree",
        type: "BOOLEAN",
        nullable: true,
        description: "Event type (Free, Paid)",
      },
      {
        name: "status",
        type: "VARCHAR",
        nullable: false,
        description: "Event status (Active, Upcoming, Completed)",
      },
      {
        name: "created_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Record creation timestamp",
      },
    ],
  },
  {
    schema_name: "main",
    table_name: "sponsors",
    table_description: "Sponsors extracted from event sponsor portal pages",
    columns: [
      {
        name: "id",
        type: "INTEGER",
        nullable: false,
        description: "Sponsor identifier",
      },
      {
        name: "event_id",
        type: "INTEGER",
        nullable: false,
        description: "Associated event ID",
      },
      {
        name: "name",
        type: "VARCHAR",
        nullable: false,
        description: "Sponsor name",
      },
      {
        name: "logo_url",
        type: "VARCHAR",
        nullable: true,
        description: "Sponsor logo URL",
      },
      {
        name: "tier",
        type: "VARCHAR",
        nullable: true,
        description: "Sponsorship tier (Gold, Silver, Bronze, etc.)",
      },
      {
        name: "website_url",
        type: "VARCHAR",
        nullable: true,
        description: "Sponsor website URL",
      },
      {
        name: "changed",
        type: "BOOLEAN",
        nullable: false,
        description: "Whether sponsor data changed on last scrape",
      },
      {
        name: "linkdinUrl",
        type: "VARCHAR",
        nullable: true,
        description: "Sponsor website URL",
      },
      {
        name: "contactEmail",
        type: "VARCHAR",
        nullable: true,
        description: "Sponsor contact email",
      },
      {
        name: "auto_refresh",
        type: "BOOLEAN",
        nullable: true,
        description: "Sponsor Auto Refresh",
      },
      {
        name: "description",
        type: "TEXT",
        nullable: true,
        description: "Sponsor description / write-up",
      },
      {
        name: "mapped_sponsor_name",
        type: "VARCHAR",
        nullable: true,
        description:
          "Mapped sponsor name from sponsor_mappings (for reference)",
      },
      {
        name: "created_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "First seen timestamp",
      },
      {
        name: "updated_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Last updated timestamp",
      },
    ],
  },
  {
    schema_name: "main",
    table_name: "sponsor_profile",
    table_description:
      "Extended profile/contact info for a sponsor (linked 1:N to sponsors.id)",
    columns: [
      {
        name: "id",
        type: "INTEGER",
        nullable: false,
        description: "Sponsor profile identifier",
      },
      {
        name: "sponsor_id",
        type: "INTEGER",
        nullable: false,
        description: "FK to sponsors.id",
      },
      {
        name: "linkdin_url",
        type: "VARCHAR",
        nullable: true,
        description: "LinkedIn URL",
      },
      {
        name: "email",
        type: "VARCHAR",
        nullable: true,
        description: "Contact email",
      },
      {
        name: "website_url",
        type: "VARCHAR",
        nullable: true,
        description: "Sponsor website URL",
      },
      {
        name: "contact_number",
        type: "VARCHAR",
        nullable: true,
        description: "Contact phone number",
      },
       {
        name: "description",
        type: "TEXT",
        nullable: true,
        description: "Sponsor description / write-up",
      },
      {
        name: "sponsor_name",
        type: "VARCHAR",
        nullable: true,
        description: "Sponsor name",
      },
      {
        name: "created_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Record creation timestamp",
      },
      {
        name: "updated_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Last updated timestamp",
      },
    ],
  },
  {
    schema_name: "main",
    table_name: "scrape_logs",
    table_description: "Logs of sponsor scraping activity",
    columns: [
      {
        name: "id",
        type: "INTEGER",
        nullable: false,
        description: "Log entry identifier",
      },
      {
        name: "event_id",
        type: "INTEGER",
        nullable: false,
        description: "Associated event ID",
      },
      {
        name: "scraped_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "When the scrape occurred",
      },
      {
        name: "changes_detected",
        type: "BOOLEAN",
        nullable: false,
        description: "Whether any changes were found",
      },
      {
        name: "summary",
        type: "TEXT",
        nullable: false,
        description: "Human-readable summary of changes",
      },
      {
        name: "sponsors_found",
        type: "INTEGER",
        nullable: true,
        description: "Number of sponsors found during scrape",
      },
    ],
  },
  {
    schema_name: "main",
    table_name: "user_events",
    table_description: "Tracks which events a subscriber has subscribed to",
    columns: [
      {
        name: "id",
        type: "INTEGER",
        nullable: false,
        description: "Record identifier",
      },
      {
        name: "user_id",
        type: "INTEGER",
        nullable: false,
        description: "FK to users table",
      },
      {
        name: "event_id",
        type: "INTEGER",
        nullable: false,
        description: "FK to events table",
      },
      {
        name: "subscribed_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "When the user subscribed to the event",
      },
    ],
  },
  {
    schema_name: "main",
    table_name: "tiers",
    table_description:
      "Canonical sponsor tier definitions with monetary values",
    columns: [
      {
        name: "id",
        type: "INTEGER",
        nullable: false,
        description: "Tier identifier",
      },
      {
        name: "tier_name",
        type: "VARCHAR",
        nullable: false,
        description: "Canonical tier name (e.g. Gold, Silver, Bronze)",
      },
      {
        name: "monetary_value",
        type: "DOUBLE",
        nullable: true,
        description: "Monetary value of the tier in USD",
      },
      {
        name: "created_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Creation timestamp",
      },
      {
        name: "updated_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Last update timestamp",
      },
    ],
  },
  {
    schema_name: "main",
    table_name: "mapping_tier",
    table_description:
      "Maps raw sponsor tier names (from scraped events) to canonical tiers",
    columns: [
      {
        name: "id",
        type: "INTEGER",
        nullable: false,
        description: "Mapping identifier",
      },
      {
        name: "found_name",
        type: "VARCHAR",
        nullable: false,
        description: "Raw tier name found in sponsor data",
      },
      {
        name: "tier_id",
        type: "INTEGER",
        nullable: false,
        description: "FK to tiers.id — the canonical tier this name maps to",
      },
      {
        name: "created_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Creation timestamp",
      },
    ],
  },
  {
    schema_name: "main",
    table_name: "sponsor_mappings",
    table_description:
      "Maps duplicate sponsor records to a canonical sponsor record",
    columns: [
      {
        name: "id",
        type: "INTEGER",
        nullable: false,
        description: "Mapping identifier",
      },
      {
        name: "received_sponsor_id",
        type: "INTEGER",
        nullable: false,
        description: "FK to sponsors.id - the duplicate/raw sponsor record",
      },
      {
        name: "mapped_sponsor_id",
        type: "INTEGER",
        nullable: false,
        description: "FK to sponsors.id - the canonical sponsor record",
      },
      {
        name: "received_name",
        type: "VARCHAR",
        nullable: true,
        description: "Cached name of the received sponsor (for reference)",
      },
      {
        name: "mapped_name",
        type: "VARCHAR",
        nullable: true,
        description: "Cached name of the canonical sponsor (for reference)",
      },
      {
        name: "created_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Creation timestamp",
      },
      {
        name: "updated_at",
        type: "TIMESTAMP",
        nullable: false,
        description: "Last update timestamp",
      },
    ],
  },
];

/**
 * Generate CREATE TABLE IF NOT EXISTS SQL
 */
function generateCreateTableSQL(table: TableDefinition): string {
  const columnDefs = table.columns
    .map((col) => {
      const nullable = col.nullable === false ? " NOT NULL" : "";
      return `  "${col.name}" ${col.type}${nullable}`;
    })
    .join(",\n");

  return `CREATE TABLE IF NOT EXISTS "${table.schema_name}"."${table.table_name}" (\n${columnDefs}\n)`;
}

function normalizeColumnType(type: string): string {
  const normalized = type.trim().toUpperCase().replace(/\s+/g, " ");
  if (normalized === "INT") return "INTEGER";
  if (normalized === "DOUBLE PRECISION") return "DOUBLE";
  if (normalized.startsWith("VARCHAR")) return "VARCHAR";
  if (normalized.startsWith("CHARACTER VARYING")) return "VARCHAR";
  if (normalized.startsWith("TIMESTAMP")) return "TIMESTAMP";
  return normalized;
}

function isSameType(expected: string, actual: string): boolean {
  return normalizeColumnType(expected) === normalizeColumnType(actual);
}

function isNullable(column: ColumnDefinition | ExistingColumn): boolean {
  return column.nullable !== false;
}

async function getExistingColumns(
  token: string,
  schemaName: string,
  tableName: string,
): Promise<ExistingColumn[]> {
  const kaman = getKamanClient(token);
  const table = await kaman.kdl.getTable(KDL_LAKEHOUSE, schemaName, tableName);

  return (table.columns || []).map((col) => ({
    name: col.name,
    type: col.type,
    nullable: col.nullable,
  }));
}

/**
 * Syncs an existing table schema by comparing name/type/nullable.
 * - Missing columns are added
 * - Type mismatches are altered
 * - Nullability mismatches are altered
 */
export async function syncTableSchema(
  token: string,
  table: TableDefinition,
): Promise<boolean> {
  try {
    const kaman = getKamanClient(token);

    const existingColumns = await getExistingColumns(
      token,
      table.schema_name,
      table.table_name,
    );
    const existingByName = new Map(
      existingColumns.map((col) => [col.name.toLowerCase(), col]),
    );
    let changedCount = 0;

    for (const expected of table.columns) {
      const current = existingByName.get(expected.name.toLowerCase());

      if (!current) {
        const nullableSql = expected.nullable === false ? " NOT NULL" : "";
        const addSql = `ALTER TABLE "${table.schema_name}"."${table.table_name}" ADD COLUMN "${expected.name}" ${expected.type}${nullableSql}`;
        await kaman.kdl.executeSQL(addSql, KDL_LAKEHOUSE);
        changedCount += 1;
        console.log(
          `[KDL] Added missing column ${table.schema_name}.${table.table_name}.${expected.name}`,
        );
        continue;
      }

      if (!isSameType(expected.type, current.type)) {
        const typeSql = `ALTER TABLE "${table.schema_name}"."${table.table_name}" ALTER COLUMN "${expected.name}" TYPE ${expected.type}`;
        await kaman.kdl.executeSQL(typeSql, KDL_LAKEHOUSE);
        changedCount += 1;
        console.log(
          `[KDL] Updated column type ${table.schema_name}.${table.table_name}.${expected.name}: ${current.type} -> ${expected.type}`,
        );
      }

      const expectedNullable = isNullable(expected);
      const currentNullable = isNullable(current);
      if (expectedNullable !== currentNullable) {
        const nullabilitySql = expectedNullable
          ? `ALTER TABLE "${table.schema_name}"."${table.table_name}" ALTER COLUMN "${expected.name}" DROP NOT NULL`
          : `ALTER TABLE "${table.schema_name}"."${table.table_name}" ALTER COLUMN "${expected.name}" SET NOT NULL`;
        await kaman.kdl.executeSQL(nullabilitySql, KDL_LAKEHOUSE);
        changedCount += 1;
        console.log(
          `[KDL] Updated column nullability ${table.schema_name}.${table.table_name}.${expected.name}: nullable=${expectedNullable}`,
        );
      }
    }

    if (changedCount === 0) {
      console.log(
        `[KDL] Schema already in sync for ${table.schema_name}.${table.table_name}`,
      );
    } else {
      console.log(
        `[KDL] Schema sync complete for ${table.schema_name}.${table.table_name}: ${changedCount} change(s)`,
      );
    }

    return true;
  } catch (error) {
    console.error(
      `[KDL] Schema sync error for ${table.schema_name}.${table.table_name}:`,
      error,
    );
    return false;
  }
}

/**
 * Check if a table exists using the kaman-connector KDL client
 */
export async function tableExists(
  token: string,
  schemaName: string,
  tableName: string,
): Promise<boolean> {
  try {

    const kaman = getKamanClient(token);

    const tables = await kaman.kdl.listTables(KDL_LAKEHOUSE, schemaName);

    return tables.some((t: any) => t.table_name === tableName);
  } catch (error) {
    console.log(
      `[KDL] Could not check table existence for ${schemaName}.${tableName}:`,
      error,
    );
    return false;
  }
}

/**
 * Create a table via SQL
 */
export async function createTable(
  token: string,
  table: TableDefinition,
): Promise<boolean> {
  try {
    const kaman = getKamanClient(token);
    const sql = generateCreateTableSQL(table);
    console.log(
      `[KDL] Creating table ${table.schema_name}.${table.table_name}`,
    );
    await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);
    console.log(
      `[KDL] Created table: ${table.schema_name}.${table.table_name}`,
    );
    return true;
  } catch (error) {
    console.error(`[KDL] Error creating table ${table.table_name}:`, error);
    return false;
  }
}

/**
 * Initialize all KDL tables for ShipGPT
 */
export async function initializeKDLTables(token: string): Promise<{
  success: boolean;
  created: string[];
  existing: string[];
  errors: string[];
}> {
  console.log("=================initializeKDLTables======================");

  const created: string[] = [];
  const existing: string[] = [];
  const errors: string[] = [];

  console.log(`[KDL] Initializing tables in lakehouse: ${KDL_LAKEHOUSE}`);

  for (const table of TABLES) {
    const fullName = `${table.schema_name}.${table.table_name}`;

    try {
      const exists = await tableExists(
        token,
        table.schema_name,
        table.table_name,
      );

      if (exists) {
        console.log(
          `[KDL] Table ${fullName} already exists, checking schema...`,
        );
        const syncSuccess = await syncTableSchema(token, table);
        if (syncSuccess) {
          existing.push(fullName);
        } else {
          errors.push(fullName);
        }
      } else {
        const success = await createTable(token, table);
        if (success) {
          created.push(fullName);
        } else {
          errors.push(fullName);
        }
      }
    } catch (error) {
      console.error(`[KDL] Error with table ${fullName}:`, error);
      errors.push(fullName);
    }
  }

  return {
    success: errors.length === 0,
    created,
    existing,
    errors,
  };
}

/**
 * Get KDL configuration
 */
export function getKDLConfig() {
  return {
    lakehouse: KDL_LAKEHOUSE,
  };
}

/**
 * Get the last inserted row from main users table in the given database/schema.
 */

/**
 * Query data using the kaman-connector KDL client
 */
export async function queryKDL<T = Record<string, unknown>>(
  token: string,
  tableName: string,
  options?: {
    where?: string;
    orderBy?: string;
    limit?: number;
    columns?: string[];
  },
  schemaName: string = "main",
): Promise<{ data: T[] }> {
  const kaman = getKamanClient(token);
  const result = await kaman.kdl.query({
    lakeName: KDL_LAKEHOUSE,
    schemaName,
    tableName,
    ...options,
  });
  return { data: (result.data || []) as T[] };
}

/**
 * Execute raw SQL on the KDL lakehouse
 */
export async function executeSQL<T = Record<string, unknown>>(
  token: string,
  sql: string,
): Promise<{ data: T[] }> {
  const kaman = getKamanClient(token);
  const result = await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);
  return { data: (result?.data || []) as T[] };
}

/**
 * Format a row value for SQL
 */
function formatSQLValue(val: SQLPrimitive): string {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "string") return `'${val.replace(/'/g, "''")}'`;
  if (val instanceof Date) return `'${val.toISOString()}'`;
  return String(val);
}

/**
 * Insert data into a KDL table
 */
export async function insertIntoKDL(
  token: string | undefined,
  tableName: string,
  data: SQLRow[],
  schemaName: string = "main",
): Promise<boolean> {
  if (data.length === 0) return true;
  const baseUrl = process.env.KAMAN_API_URL || "https://kaman.ai";
  console.log(
    `[KDL] insertIntoKDL: ${data.length} row(s) into ${schemaName}.${tableName} | lakehouse=${KDL_LAKEHOUSE} | baseUrl=${baseUrl} | token=${token ? token.substring(0, 8) + "..." : "none"}`,
  );

  let successCount = 0;
  const kaman = getKamanClient(token);

  for (let i = 0; i < data.length; i++) {
    const row = data[i];
    const columns = Object.keys(row);
    const values = columns.map((col) => formatSQLValue(row[col]));
    const sql = `INSERT INTO "${schemaName}"."${tableName}" ("${columns.join('", "')}") VALUES (${values.join(", ")});`;
    console.log("====================SQL===========================");
    console.log(sql);
    console.log("====================SQL===========================");

    try {
      console.log(
        `[KDL] INSERT [${i + 1}/${data.length}] ${tableName}: ${sql.substring(0, 200)}...`,
      );
      await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);
      successCount++;
      console.log(`[KDL] INSERT [${i + 1}/${data.length}] ${tableName}: OK`);
    } catch (error: any) {
      console.error(
        `[KDL] INSERT [${i + 1}/${data.length}] ${tableName}: FAILED`,
        {
          status: error?.status,
          statusText: error?.statusText,
          message: error?.message,
          sql: sql.substring(0, 300),
        },
      );
    }
  }

  console.log(
    `[KDL] insertIntoKDL: ${successCount}/${data.length} rows inserted into ${tableName}`,
  );
  return successCount > 0;
}

/**
 * Upsert data into a KDL table.
 * Tries UPDATE first (matching on whereColumn), falls back to INSERT if no match.
 */
export async function upsertIntoKDL(
  token: string | undefined,
  tableName: string,
  data: SQLRow,
  whereClause: string,
  schemaName: string = "main",
): Promise<boolean> {
  const baseUrl = process.env.KAMAN_API_URL || "https://kaman.ai";
  console.log(
    `[KDL] upsertIntoKDL: ${schemaName}.${tableName} WHERE ${whereClause} | baseUrl=${baseUrl}`,
  );

  const kaman = getKamanClient(token);

  try {
    // Check if row exists
    const existing = await kaman.kdl.query({
      lakeName: KDL_LAKEHOUSE,
      schemaName,
      tableName,
      where: whereClause,
      limit: 1,
    });

    if (existing.data && existing.data.length > 0) {
      // UPDATE
      const setClauses = Object.entries(data)
        .filter(([col]) => col !== "id" && col !== "created_at") // don't update id or created_at
        .map(([col, val]) => `"${col}" = ${formatSQLValue(val)}`)
        .join(", ");
      const sql = `UPDATE "${schemaName}"."${tableName}" SET ${setClauses} WHERE ${whereClause}`;
      console.log(`[KDL] UPSERT (UPDATE): ${sql.substring(0, 300)}...`);
      await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);
      console.log(`[KDL] UPSERT (UPDATE): OK`);
    } else {
      // INSERT
      const columns = Object.keys(data);
      const values = columns.map((col) => formatSQLValue(data[col]));
      const sql = `INSERT INTO "${schemaName}"."${tableName}" ("${columns.join('", "')}") VALUES (${values.join(", ")})`;
      console.log(`[KDL] UPSERT (INSERT): ${sql.substring(0, 300)}...`);
      await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);
      console.log(`[KDL] UPSERT (INSERT): OK`);
    }

    return true;
  } catch (error: any) {
    console.error(`[KDL] upsertIntoKDL error for ${tableName}:`, {
      status: error?.status,
      statusText: error?.statusText,
      message: error?.message,
      whereClause,
    });
    return false;
  }
}

/**
 * Update data in a KDL table
 */
export async function updateInKDL(
  token: string,
  tableName: string,
  data: SQLRow,
  whereClause: string,
  schemaName: string = "main",
): Promise<boolean> {
  try {
    const kaman = getKamanClient(token);

    const setClauses = Object.entries(data)
      .map(([col, val]) => `"${col}" = ${formatSQLValue(val)}`)
      .join(", ");

    const sql = `UPDATE "${schemaName}"."${tableName}" SET ${setClauses} WHERE ${whereClause}`;
    console.log(`[KDL] UPDATE ${tableName}: ${sql.substring(0, 300)}...`);
    await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);
    console.log(`[KDL] UPDATE ${tableName}: OK`);
    return true;
  } catch (error: any) {
    console.error(`[KDL] Error updating ${tableName}:`, {
      status: error?.status,
      statusText: error?.statusText,
      message: error?.message,
    });
    return false;
  }
}

/**
 * Delete data from a KDL table
 */
export async function deleteFromKDL(
  token: string,
  tableName: string,
  whereClause: string,
  schemaName: string = "main",
): Promise<boolean> {
  try {
    const kaman = getKamanClient(token);
    const sql = `DELETE FROM "${schemaName}"."${tableName}" WHERE ${whereClause}`;
    await kaman.kdl.executeSQL(sql, KDL_LAKEHOUSE);
    return true;
  } catch (error) {
    console.error(`[KDL] Error deleting from ${tableName}:`, error);
    return false;
  }
}

export async function getLastInsertedRow(
  token: string | undefined,
  databaseName: string,
  tableName: string,
  schemaName: string = "main",
): Promise<SQLRow | null> {
  try {
    const kaman = getKamanClient(token);
    const result = await kaman.kdl.query({
      lakeName: databaseName,
      schemaName,
      tableName,
      orderBy: "id DESC",
      limit: 1,
    });

    if (!result?.data || result.data.length === 0) {
      return null;
    }

    const rowValues = result.data[0];
    const row: SQLRow = {};
    result.columns.forEach((col, idx) => {
      row[col] = rowValues[idx] as SQLPrimitive;
    });

    return result.data[0] as unknown as SQLRow;
  } catch (error: unknown) {
    console.error(
      `[KDL] getLastInsertedRow error for ${schemaName}.${tableName}:`,
      error,
    );
    return null;
  }
}
