import { kdlRoute } from "@/lib/kdlRoute";
import { listLakes } from "@/lib/kdlService";

/** GET /api/kdl/lakes: the lakes the signed-in user can see. */
export const GET = kdlRoute("lakes", ({ kaman }) => listLakes(kaman));
