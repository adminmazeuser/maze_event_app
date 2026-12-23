import { kdlRoute } from "@/lib/kdlRoute";
import { getTable, listTables } from "@/lib/kdlService";
import { existingTableName, lakeOrSchemaName } from "@/lib/kdlTypes";

/**
 * GET /api/kdl/tables?lake=…&schema=…           the tables in a schema
 * GET /api/kdl/tables?lake=…&schema=…&table=…   one table, with its row count
 */
export const GET = kdlRoute("tables", ({ req, kaman }) => {
  const params = req.nextUrl.searchParams;
  const lake = lakeOrSchemaName(params.get("lake"), "lake");
  const schema = lakeOrSchemaName(params.get("schema"), "schema");
  const table = params.get("table");
  return table
    ? getTable(kaman, lake, schema, existingTableName(table))
    : listTables(kaman, lake, schema);
});
