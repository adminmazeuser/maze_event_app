"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Calendar, Users, Bell, CreditCard, AlertTriangle, Star, Clock, Loader2 } from "lucide-react";
import { getUserFromCookie } from "@/lib/getUserFromCookie";
import { fetchWithAuth, parseDbTimestamp } from "@/lib/utils";
import { sponsorsApiUrl } from "@/lib/sponsorsApi";

export default function SubscriberDashboard() {
  const [user] = useState(() => getUserFromCookie());
  const router = useRouter();
  const [stats, setStats] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [trackedEventNames, setTrackedEventNames] = useState<string[]>([]);
  const [sponsorsVisibleCount, setSponsorsVisibleCount] = useState<number>(0);
  const [recentChangesCount, setRecentChangesCount] = useState<number>(0);
  const [sponsorRows, setSponsorRows] = useState<any[]>([]);
  const [scrapeItems, setScrapeItems] = useState<any[]>([]);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetchWithAuth("/api/dashboard/stats");
        if (res.ok) {
          const data = await res.json();
          setStats(data);
        }
      } catch (err) {
        console.error("Failed to load stats for subscriber dashboard", err);
      } finally {
        setLoading(false);
      }
    };

    load();
  }, []);
console.log(stats,"==========>>>>");

  // fetch recent scrape logs and derive latest per tracked event
  useEffect(() => {
    const loadScrapeLogs = async () => {
      if (!stats) return;
      try {
        const res = await fetchWithAuth(`/api/scrape-logs?limit=50`);
        if (!res.ok) return;
        const body = await res.json();
        const logs = body.data || [];

        const trackedIds: string[] = (stats?.trackedEventIds || []).map(
          (id: any) => String(id),
        );
        const eventsMap = new Map<string, { name?: string }>(
          (stats.trackedEvents || []).map((e: any) => [String(e.id), e]),
        );

        const seen = new Set<string>();
        const items: any[] = [];
        for (const log of logs) {
          const eid = String(log.event_id);
          if (!trackedIds.includes(eid)) continue;
          if (seen.has(eid)) continue; // we want latest per event (logs are ordered desc)
          seen.add(eid);
          const ev = eventsMap.get(eid);
          items.push({
            eventId: eid,
            eventName: ev?.name || log.event_name || `Event ${eid}`,
            summary: log.summary || log.changes_description || "",
            scraped_at: log.scraped_at || log.updated_at || log.created_at,
            changes: Number(log.changes_detected || 0),
          });
          if (items.length >= 5) break;
        }

        setScrapeItems(items);
      } catch (err) {
        console.error("Failed to load scrape logs", err);
      }
    };

    loadScrapeLogs();
  }, [stats]);

  useEffect(() => {
    // fetch subscriber's events (via events-with-sponsors which returns sponsors with event info)
    const loadTrackedEvents = async () => {
      try {
        const res = await fetchWithAuth(sponsorsApiUrl("subscriber", "limit=10000"));
        if (!res.ok) return;
        const data = await res.json();
        const sponsors = data.sponsors || [];
        setSponsorRows(sponsors);
        // log sponsors and counts for debugging
        console.log("SubscriberDashboard: sponsors count ->", sponsors.length);
        console.log("SubscriberDashboard: sponsors ->", sponsors);
        // derive unique event ids/names from sponsor rows
        const sponsorEventIds = new Set(sponsors.map((s: any) => String(s.event_id)).filter(Boolean));
        const sponsorNames: string[] = Array.from(
          new Set(
            sponsors
              .map((s: any) => String(s?.event_name || "").trim())
              .filter(Boolean),
          ),
        );
        console.log("SubscriberDashboard: sponsor event ids ->", Array.from(sponsorEventIds));

        // If server-side stats include trackedEventIds, use them to include events with zero sponsors
        const trackedIdsFromStats: string[] = (stats?.trackedEventIds || []).map((id: any) => String(id));
        const trackedCount = stats?.trackedEventsCount ?? trackedIdsFromStats.length ?? sponsorNames.length;

        // compute events that have no sponsors: trackedCount minus number of sponsor event ids
        const eventsWithNoSponsors = Math.max(0, trackedCount - sponsorEventIds.size);
        console.log("SubscriberDashboard: eventsWithNoSponsors ->", eventsWithNoSponsors, "(trackedCount)", trackedCount, "(sponsorEventIds.size)", sponsorEventIds.size);

        // tracked event names: prefer names from stats.events mapped by tracked ids, fallback to sponsor-derived names
        let trackedNames: string[] = [];
        if (
          Array.isArray(trackedIdsFromStats) &&
          trackedIdsFromStats.length > 0 &&
          Array.isArray(stats?.trackedEvents)
        ) {
          const eventsMap = new Map<string, string>(
            (stats.trackedEvents || []).map((e: any) => [String(e.id), String(e?.name || "")]),
          );
          trackedNames = trackedIdsFromStats.map(
            (id) => eventsMap.get(id) || `Event ${id}`,
          );
        } else {
          trackedNames = sponsorNames;
        }

        console.log("SubscriberDashboard: tracked event names ->", trackedNames);
        setTrackedEventNames(trackedNames);

        // count sponsor rows plus 1 for each tracked event that has zero sponsors
        setSponsorsVisibleCount(sponsors.length );
        const changes = sponsors.filter((s: any) => !!s.changed).length;
        console.log("SubscriberDashboard: recent changes count ->", changes);
        setRecentChangesCount(changes);
      } catch (err) {
        console.error("Failed to load tracked events for subscriber", err);
      }
    };
    loadTrackedEvents();
    
    const onSubsChanged = () => {
      loadTrackedEvents();
    };
    
    window.addEventListener("subscriptions:changed", onSubsChanged as EventListener);
    
    return () => {
      window.removeEventListener("subscriptions:changed", onSubsChanged as EventListener);
    };
  // re-run when stats changes so we can include tracked event ids from server
  }, [stats]);

  // fallback placeholder values (derived from subscriber-specific data)
  const plan = "Free";
  const eventsTracked = trackedEventNames.length;
  const sponsorsVisible = sponsorsVisibleCount ?? 0;
  const recentChanges = recentChangesCount ?? 0;
  const trackedIdsFromStats: string[] = (stats?.trackedEventIds || []).map((id: any) => String(id));
  const activeTrackedCount = Array.isArray(stats?.trackedEvents)
    ? stats.trackedEvents.filter(
        (e: any) => trackedIdsFromStats.includes(String(e.id)) && String(e.status || "").toLowerCase() === "active",
      ).length
    : 0;

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-2xl font-bold">
            Welcome back, {user?.name || user?.email?.split("@")[0]}
          </h1>
          <p className="text-muted-foreground">
  Here&apos;s what&apos;s happening with your tracked events and sponsors.
</p>
        </div>
        
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardContent className="mt-2">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Your Plan</p>
                <div className="text-lg font-semibold mt-2">{plan}</div>
                <p className="text-xs text-muted-foreground mt-1">
                  Free events only
                </p>
              </div>
              <CreditCard className="h-5 w-5 text-primary" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="mt-2">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Events Tracked</p>
                <div className="text-lg font-semibold mt-2">
                  {stats?.trackedEventsCount}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {activeTrackedCount} currently active
                </p>
              </div>
              <Calendar className="h-5 w-5 text-primary" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="mt-2">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground">
                  Sponsors Visible
                </p>
                <div className="text-lg font-semibold mt-2">
                  {sponsorsVisible}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {sponsorsVisible} total across events
                </p>
              </div>
              <Users className="h-5 w-5 text-primary" />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="mt-2">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs text-muted-foreground">Recent Changes</p>
                <div className="text-lg font-semibold mt-2">
                  {recentChanges}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Review updates below
                </p>
              </div>
              <AlertTriangle className="h-5 w-5 text-red-600" />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between py-1">
            <CardTitle className="text-sm leading-none">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-primary" />
                <span>Your Events</span>
              </div>
            </CardTitle>
            <div className="flex items-center">
              <Button
                variant="ghost"
                onClick={() => router.push("/dashboard/events")}
                // className="h-8"
              >
                View All →
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {/** Show only active tracked events with sponsor counts and change badges */}
            {(() => {
              const trackedIds: string[] = (stats?.trackedEventIds || []).map(
                (id: any) => String(id),
              );
              const eventsList: any[] = Array.isArray(stats?.trackedEvents)
                ? stats.trackedEvents
                : [];

              // map sponsors by event id
              const sponsorCountMap = new Map<string, number>();
              const sponsorChangedMap = new Map<string, number>();
              sponsorRows.forEach((s: any) => {
                const id = String(s.event_id);
                sponsorCountMap.set(id, (sponsorCountMap.get(id) || 0) + 1);
                if (s.changed)
                  sponsorChangedMap.set(
                    id,
                    (sponsorChangedMap.get(id) || 0) + 1,
                  );
              });

              // derive active tracked events (from stats.events) using tracked ids
              const activeTracked = eventsList
                .filter((e: any) => {
                  const status = String(e.status || "").toLowerCase();
                  return (
                    trackedIds.includes(String(e.id)) &&
                    (status === "active" || status === "upcoming")
                  );
                })
                .map((e: any) => ({
                  id: String(e.id),
                  name: e.name,
                  location: e.location,
                  status: String(e.status || ""),
                  sponsors: sponsorCountMap.get(String(e.id)) || 0,
                  changed: sponsorChangedMap.get(String(e.id)) || 0,
                }));

              if (activeTracked.length === 0) {
                return (
                  <p className="text-sm text-muted-foreground">
                    No active events tracked
                  </p>
                );
              }

              return (
                <div className="rounded-md border bg-muted/20 p-4">
                  <ul className="space-y-3">
                    {activeTracked.map((ev) => (
                      <li
                        key={ev.id}
                        className="bg-white rounded-md border px-4 py-3"
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-sm font-semibold text-foreground">
                              {ev.name}
                            </div>
                            <div className="text-xs text-muted-foreground mt-1">
                              {ev.location} · {ev.sponsors} sponsor
                              {ev.sponsors !== 1 ? "s" : ""}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {ev.changed > 0 && (
                              <span className="inline-flex items-center rounded-full bg-red-600 text-white text-xs px-2 py-0.5">
                                {ev.changed} changed
                              </span>
                            )}
                            <span
                              className={`inline-flex items-center rounded-full text-xs px-2 py-0.5 ${String(ev.status).toLowerCase() === "upcoming" ? "bg-yellow-100 text-yellow-800" : "bg-blue-600 text-white"}`}
                            >
                              {ev.status}
                            </span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })()}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between py-1">
            <CardTitle className="text-sm leading-none">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-primary" />
                <span>Recent Sponsor Changes</span>
              </div>
            </CardTitle>
            <div>
              <Button
                variant="ghost"
                onClick={() => router.push("/dashboard/sponsors")}
                className="h-8"
              >
                All Sponsors →
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {(() => {
              const changed = sponsorRows.filter((s: any) => !!s.changed);
              // sort by scraped_at desc (prefer scraped_at timestamp)
              changed.sort((a: any, b: any) => {
                const ta = parseDbTimestamp(a.scraped_at || 0).getTime();
                const tb = parseDbTimestamp(b.scraped_at || 0).getTime();
                return tb - ta;
              });
              const top = changed.slice(0, 2);
              if (top.length === 0) {
                return (
                  <p className="text-sm text-muted-foreground">
                    No recent changes
                  </p>
                );
              }

              return (
                <ul className="space-y-3">
                  {top.map((s: any) => (
                    <li
                      key={s.id}
                      className="bg-white rounded-md border px-4 py-3 flex items-center justify-between"
                    >
                      <div className="flex items-center gap-3">
                        <div className="h-8 w-8 rounded-full bg-slate-100 flex items-center justify-center text-sm font-semibold text-slate-700">
                          {(s.mapped_sponsor_name || s.name || "?").charAt(0)}
                        </div>
                        <div>
                          <div className="text-sm font-medium text-foreground">
                            {s.mapped_sponsor_name || s.name}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {s.event_name}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center rounded-full bg-red-600 text-white text-xs px-2 py-0.5">
                          Changed
                        </span>
                        <div className="text-xs text-muted-foreground">
                          {s.scraped_at
                            ? parseDbTimestamp(s.scraped_at).toLocaleDateString()
                            : ""}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              );
            })()}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-primary" />
                <span>Refresh Activity</span>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {scrapeItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Recent scrape activity will appear here.
              </p>
            ) : (
              <ul className="space-y-4">
                {scrapeItems.map((it) => (
                  <li key={it.eventId} className="flex flex-col">
                    <div className="flex items-start gap-3">
                      <div
                        className={`mt-1 h-2 w-2 rounded-full ${it.changes > 0 ? "bg-red-600" : "bg-slate-300"}`}
                      />
                      <div className="flex-1">
                        <div className="flex items-center justify-between">
                          <div className="text-sm font-medium text-foreground">
                            {it.eventName}
                          </div>
                          {it.changes > 0 && (
                            <span className="inline-flex items-center rounded-full bg-red-600 text-white text-xs px-2 py-0.5">
                              Changed
                            </span>
                          )}
                        </div>
                        {/* <div className="text-xs text-muted-foreground mt-2">{it.summary}</div> */}
                      </div>
                      <div className="text-xs text-muted-foreground ml-4">
                        {parseDbTimestamp(it.scraped_at).toLocaleString()}
                      </div>
                    </div>
                    <div className="border-t my-3" />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
