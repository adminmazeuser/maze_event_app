import { kdlRoute, readJsonBody } from "@/lib/kdlRoute";
import { updateRows } from "@/lib/kdlService";
import { existingTableName, lakeOrSchemaName, wherePredicate } from "@/lib/kdlTypes";

/**
 * PATCH /api/kdl/rows/update
 * { lake, schema, table, set: { column: value, … }, where: "id = 42" }
 *
 * `where` is required and is evaluated by the engine. Answers { changed }.
 */
export const PATCH = kdlRoute("update rows", async ({ req, kaman }) => {
  const body = await readJsonBody(req);
  const lake = lakeOrSchemaName(body.lake, "lake");
  const schema = lakeOrSchemaName(body.schema, "schema");
  const table = existingTableName(body.table);
  const where = wherePredicate(body.where);
  return updateRows(kaman, lake, schema, table, body.set, where);
});
