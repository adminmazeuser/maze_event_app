import { NextRequest, NextResponse } from "next/server";
import {
  eventsErrorBody,
  getSubscriberEvents,
  parseEventsQuery,
  resolveEventsCaller,
} from "@/lib/eventsQuery";

/**
 * GET /api/events/subscriber: the logged-in subscriber's events (only the
 * events they subscribed to, one row per sponsor). Same filters as before:
 *   page, limit, search, status, includePast, tier, changed, eventName,
 *   startDate + endDate, eventIds
 * Subscribers only.
 */
export async function GET(request: NextRequest) {
  try {
    const caller = await resolveEventsCaller();
    if (!caller.loggedIn) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    if (caller.role !== "subscriber" || !caller.userId) {
      return NextResponse.json({ error: "Subscribers only" }, { status: 403 });
    }

    const query = parseEventsQuery(new URL(request.url).searchParams);
    return NextResponse.json(await getSubscriberEvents(query, caller.userId));
  } catch (error: any) {
    console.error("[Events Subscriber GET] error:", error);
    return NextResponse.json(eventsErrorBody(error), { status: error?.status || 500 });
  }
}
