import { kdlRoute, readJsonBody } from "@/lib/kdlRoute";
import { addColumns } from "@/lib/kdlService";
import { columnDefs, existingTableName, lakeOrSchemaName } from "@/lib/kdlTypes";

/**
 * POST /api/kdl/tables/columns
 * { lake, schema, table, columns: [{ name, ty, nullable? }] }
 */
export const POST = kdlRoute("add columns", async ({ req, kaman }) => {
  const body = await readJsonBody(req);
  const lake = lakeOrSchemaName(body.lake, "lake");
  const schema = lakeOrSchemaName(body.schema, "schema");
  const table = existingTableName(body.table);
  return addColumns(kaman, lake, schema, table, columnDefs(body.columns));
});
