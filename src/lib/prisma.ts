/**
 * Prisma client for the MAZEEVENT Postgres database.
 *
 * Every app API route (except login/auth, which runs on the Kaman platform,
 * and the Kaman agent calls) reads and writes through this client.
 *
 * The schema in prisma/schema.prisma is introspected from the live database
 * (`yarn prisma:pull`), then `yarn prisma:generate` regenerates the client.
 */

import { Prisma, PrismaClient } from "@prisma/client";
import { requestLakeSync } from "./kaman";

const KDL_LAKEHOUSE = process.env.KDL_LAKEHOUSE || "mazeevents";

// The Kaman lake keeps a synced copy of these tables, and the login/user
// code (auth/users, services/users) still reads them from the lake. After a
// write we ask the lake to re-sync so those reads see it without waiting for
// the 6-hour refresh. Requests are debounced per table in requestLakeSync.
const LAKE_SYNCED_TABLES = new Set(["events", "user_events"]);
const WRITE_OPERATIONS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);

function createClient() {
  return new PrismaClient({
    log: process.env.PRISMA_LOG_QUERIES === "true" ? ["query", "warn", "error"] : ["warn", "error"],
  }).$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const result = await query(args);
          if (WRITE_OPERATIONS.has(operation) && LAKE_SYNCED_TABLES.has(model)) {
            requestLakeSync(undefined, KDL_LAKEHOUSE, "public", model);
          }
          return result;
        },
      },
    },
  });
}

export type AppPrismaClient = ReturnType<typeof createClient>;

declare global {
  // Reuse one client across Next.js dev hot reloads
  var __mazeEventsPrisma: AppPrismaClient | undefined;
}

export const prisma: AppPrismaClient = globalThis.__mazeEventsPrisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__mazeEventsPrisma = prisma;
}

// ============================================================================
// IDs
// The tables have no sequence: ids are MAX(id) + 1, as before. If two
// requests pick the same id the insert fails with P2002 and is retried.
// ============================================================================

type IdModel = {
  aggregate(args: { _max: { id: true } }): Promise<{ _max: { id: number | null } }>;
};

export async function nextId(model: IdModel): Promise<number> {
  const result = await model.aggregate({ _max: { id: true } });
  return (result._max.id ?? 0) + 1;
}

/** Run `create(id)` with the next free id, retrying if another request took it. */
export async function createWithNextId<T>(
  model: IdModel,
  create: (id: number) => Promise<T>,
  attempts = 5,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const id = await nextId(model);
    try {
      return await create(id);
    } catch (error) {
      if (attempt < attempts && isUniqueViolation(error)) continue;
      throw error;
    }
  }
}

export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

// ============================================================================
// Values in and out
// API responses keep the shape the frontend already uses: dates as
// "YYYY-MM-DD", timestamps as Postgres text ("YYYY-MM-DD HH:MM:SS.mmm"),
// counts and numerics as numbers.
// ============================================================================

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Date column → "YYYY-MM-DD" */
export function formatDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Timestamp column → "YYYY-MM-DD HH:MM:SS[.mmm]" (stored as UTC wall time) */
export function formatTimestamp(d: Date): string {
  const ms = d.getUTCMilliseconds();
  const fraction = ms ? `.${pad(ms, 3).replace(/0+$/, "")}` : "";
  return `${formatDate(d)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}${fraction}`;
}

/** Keys ending in _date hold DATE columns (start_date, event_end_date, …). */
const isDateKey = (key: string) => /_date$/i.test(key);

function serializeValue(value: unknown, key: string): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return isDateKey(key) ? formatDate(value) : formatTimestamp(value);
  if (typeof value === "bigint") return Number(value);
  if (Prisma.Decimal.isDecimal(value)) return Number(value);
  if (Array.isArray(value)) return value.map((v) => serializeValue(v, key));
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, serializeValue(v, k)]),
    );
  }
  return value;
}

/**
 * Convert Prisma results (rows, arrays of rows, $queryRaw output) to the
 * plain JSON shape the API returned before.
 */
export function serialize<T = any>(value: unknown): T {
  return serializeValue(value, "") as T;
}

/** API input → Date for a DATE or TIMESTAMP column (null/'' → null). */
export function toDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return value;
  const s = String(value).trim();
  // "YYYY-MM-DD" and "YYYY-MM-DD HH:MM:SS" (no zone) are wall times: read as UTC.
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(s)
    ? `${s}T00:00:00Z`
    : /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)
      ? `${s.replace(" ", "T")}Z`
      : s;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Case-insensitive exact match, i.e. LOWER(col) = LOWER(value).
 * Prisma turns `mode: "insensitive"` into ILIKE, so % and _ are escaped
 * to stop them acting as wildcards.
 */
export function equalsIgnoreCase(value: string) {
  return { equals: value.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
}

export { Prisma };
