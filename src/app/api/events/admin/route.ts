import { NextRequest, NextResponse } from "next/server";
import {
  eventsErrorBody,
  getAdminEvents,
  parseEventsQuery,
  resolveEventsCaller,
} from "@/lib/eventsQuery";

/**
 * GET /api/events/admin: the admin events list (every event, with its
 * sponsors and subscription). Same filters as before:
 *   page, limit, search, status, includePast, startDate + endDate, eventIds
 * Admins only (Admin / Client Administrator).
 */
export async function GET(request: NextRequest) {
  try {
    const caller = await resolveEventsCaller();

    console.log("================Caller===================")
    console.log(caller)
    console.log("================Caller===================")

    if (!caller.loggedIn) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    if (caller.role !== "admin") {
      return NextResponse.json({ error: "Admins only" }, { status: 403 });
    }

    const query = parseEventsQuery(new URL(request.url).searchParams);
console.log("================query===================")
    console.log(query)
    console.log("================query===================")

    return NextResponse.json(await getAdminEvents(query, caller.userId, caller.role));
  } catch (error: any) {
    console.error("[Events Admin GET] error:", error);
    return NextResponse.json(eventsErrorBody(error), { status: error?.status || 500 });
  }
}
