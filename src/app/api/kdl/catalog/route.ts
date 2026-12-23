import { kdlRoute } from "@/lib/kdlRoute";
import { getCatalog } from "@/lib/kdlService";

/** GET /api/kdl/catalog: every readable table in every lake, with columns. */
export const GET = kdlRoute("catalog", ({ kaman }) => getCatalog(kaman));
