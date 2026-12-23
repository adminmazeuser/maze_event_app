import { kdlRoute } from "@/lib/kdlRoute";
import { readRows } from "@/lib/kdlService";
import { DEFAULT_QUERY_LIMIT, existingTableName, intParam, lakeOrSchemaName, MAX_QUERY_LIMIT } from "@/lib/kdlTypes";

/**
 * GET /api/kdl/rows?lake=…&schema=…&table=…&limit=100&offset=0
 * A page of a table's records: { columns, rows, totalCount }.
 */
export const GET = kdlRoute("rows", ({ req, kaman }) => {
  const params = req.nextUrl.searchParams;
  const lake = lakeOrSchemaName(params.get("lake"), "lake");
  const schema = lakeOrSchemaName(params.get("schema"), "schema");
  const table = existingTableName(params.get("table"));
  const limit = intParam(params.get("limit"), "limit", 1, MAX_QUERY_LIMIT, DEFAULT_QUERY_LIMIT);
  const offset = intParam(params.get("offset"), "offset", 0, Number.MAX_SAFE_INTEGER, 0);
  return readRows(kaman, lake, schema, table, { limit, offset });
});
