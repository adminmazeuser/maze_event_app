import { kdlRoute, readJsonBody } from "@/lib/kdlRoute";
import { createTable } from "@/lib/kdlService";
import { columnDefs, KdlValidationError, lakeOrSchemaName, newTableName } from "@/lib/kdlTypes";

/**
 * POST /api/kdl/tables/create
 * { lake, schema, name, columns: [{ name, ty, nullable? }], claimOwner? }
 *
 * `claimOwner` makes the creator the table's owner in Kaman, so they can
 * grant its roles without a platform administrator.
 */
export const POST = kdlRoute(
  "create table",
  async ({ req, kaman }) => {
    const body = await readJsonBody(req);
    const lake = lakeOrSchemaName(body.lake, "lake");
    const schema = lakeOrSchemaName(body.schema, "schema");
    const name = newTableName(body.name);
    const columns = columnDefs(body.columns);
    if (body.claimOwner !== undefined && typeof body.claimOwner !== "boolean") {
      throw new KdlValidationError("claimOwner must be true or false");
    }
    return createTable(kaman, lake, schema, { name, columns, claimOwner: body.claimOwner === true });
  },
  201,
);
