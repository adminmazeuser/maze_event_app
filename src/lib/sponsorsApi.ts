/**
 * Which sponsors API each role calls (decided in the UI).
 *
 *   admin      → GET /api/sponsors/admin       (all canonical sponsors, with merged aliases)
 *   subscriber → GET /api/sponsors/subscriber  (sponsors of the user's subscribed events)
 *
 * The page picks the role from the logged-in user (isAdminRole) and calls the
 * matching API directly. Create / edit / delete stay on /api/sponsors.
 */

export type SponsorsRole = "admin" | "subscriber";

export const SPONSORS_API: Record<SponsorsRole, string> = {
  admin: "/api/sponsors/admin",
  subscriber: "/api/sponsors/subscriber",
};

/** URL of the sponsors API for `role`, with optional query params. */
export function sponsorsApiUrl(role: SponsorsRole, params?: URLSearchParams | string): string {
  const query = params ? params.toString() : "";
  return query ? `${SPONSORS_API[role]}?${query}` : SPONSORS_API[role];
}
