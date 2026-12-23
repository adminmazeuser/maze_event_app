import { kdlRoute, readJsonBody } from "@/lib/kdlRoute";
import { insertRows } from "@/lib/kdlService";
import { existingTableName, lakeOrSchemaName } from "@/lib/kdlTypes";

/**
 * POST /api/kdl/rows/insert
 * { lake, schema, table, rows: [{ column: value, … }, …] }
 *
 * Values are checked against the table's column types before anything is
 * sent. Answers { inserted }.
 */
export const POST = kdlRoute(
  "insert rows",
  async ({ req, kaman }) => {
    const body = await readJsonBody(req);
    const lake = lakeOrSchemaName(body.lake, "lake");
    const schema = lakeOrSchemaName(body.schema, "schema");
    const table = existingTableName(body.table);
    return insertRows(kaman, lake, schema, table, body.rows);
  },
  201,
);
