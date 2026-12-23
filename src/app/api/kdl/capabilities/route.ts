import { kdlRoute } from "@/lib/kdlRoute";
import { getCapabilities } from "@/lib/kdlService";

/** GET /api/kdl/capabilities: what the KDL runtime supports (alterTable, rls, …). */
export const GET = kdlRoute("capabilities", ({ kaman }) => getCapabilities(kaman));
