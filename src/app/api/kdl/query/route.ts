import { kdlRoute, readJsonBody } from "@/lib/kdlRoute";
import { runSelect } from "@/lib/kdlService";
import { DEFAULT_QUERY_LIMIT, intParam, lakeOrSchemaName, MAX_QUERY_LIMIT, selectSql } from "@/lib/kdlTypes";

/**
 * POST /api/kdl/query
 * { lake, schema, sql: "SELECT …", limit? }
 *
 * Read-only: one SELECT or WITH … SELECT. The engine refuses anything else
 * too, and applies the user's row-level security and column masks.
 */
export const POST = kdlRoute("query", async ({ req, kaman }) => {
  const body = await readJsonBody(req);
  const lake = lakeOrSchemaName(body.lake, "lake");
  const schema = lakeOrSchemaName(body.schema, "schema");
  const sql = selectSql(body.sql);
  const limit = intParam(body.limit, "limit", 1, MAX_QUERY_LIMIT, DEFAULT_QUERY_LIMIT);
  return runSelect(kaman, lake, schema, sql, limit);
});
