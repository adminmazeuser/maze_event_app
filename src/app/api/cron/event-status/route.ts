import { NextRequest, NextResponse } from "next/server";
import { getToken } from "@/lib/auth";
import { syncEventStatuses } from "@/lib/eventStatus";

/**
 * POST /api/cron/event-status — run the event status update now.
 * The same job runs daily on its own (src/lib/cron.ts); this is for a manual
 * run or an external scheduler.
 *
 * Auth: a logged-in user, or header `x-cron-secret: <CRON_SECRET>`.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const hasSecret = !!secret && request.headers.get("x-cron-secret") === secret;
  if (!hasSecret && !(await getToken())) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    const result = await syncEventStatuses();
    console.log(`[Cron:EventStatus] manual | today=${result.today} | updated=${result.total}`);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error("[Cron:EventStatus] manual run failed:", error);
    return NextResponse.json({ error: "Failed to update event statuses" }, { status: 500 });
  }
}
