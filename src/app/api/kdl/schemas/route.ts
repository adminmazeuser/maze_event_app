import { kdlRoute } from "@/lib/kdlRoute";
import { listSchemas } from "@/lib/kdlService";
import { lakeOrSchemaName } from "@/lib/kdlTypes";

/** GET /api/kdl/schemas?lake=…: the schemas in a lake. */
export const GET = kdlRoute("schemas", ({ req, kaman }) => {
  const lake = lakeOrSchemaName(req.nextUrl.searchParams.get("lake"), "lake");
  return listSchemas(kaman, lake);
});
