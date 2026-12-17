/**
 * Which events API each role calls (decided in the UI).
 *
 *   admin      → GET /api/events/admin       (every event, with sponsors)
 *   subscriber → GET /api/events/subscriber  (only the user's subscribed events)
 *
 * The page picks the role from the logged-in user (isAdminRole) and calls the
 * matching API directly. Create / edit / delete stay on /api/events.
 */

export type EventsRole = "admin" | "subscriber";

export const EVENTS_API: Record<EventsRole, string> = {
  admin: "/api/events/admin",
  subscriber: "/api/events/subscriber",
};

/** URL of the events API for `role`, with optional query params. */
export function eventsApiUrl(role: EventsRole, params?: URLSearchParams | string): string {
  const query = params ? params.toString() : "";
  return query ? `${EVENTS_API[role]}?${query}` : EVENTS_API[role];
}
