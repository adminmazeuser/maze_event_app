"use client";

import { useEffect, useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ExternalLink, AlertCircle, LayoutList, TableIcon, ChevronDown, Loader2, Calendar } from "lucide-react";
import { cn, fetchWithAuth } from "@/lib/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

interface Event {
  id: string | number;
  name: string;
  status: string;
}

interface Sponsor {
  id: number;
  event_id: number;
  name: string;
  logo_url: string | null;
  tier: string | null;
  website_url: string | null;
  changed: boolean;
  created_at: string;
  updated_at: string;
}

const tierColors: Record<string, string> = {
  Gold: "bg-yellow-100 text-yellow-800 border-yellow-300",
  Silver: "bg-gray-100 text-gray-600 border-gray-300",
  Bronze: "bg-orange-100 text-orange-800 border-orange-300",
  Platinum: "bg-purple-100 text-purple-800 border-purple-300",
  Diamond: "bg-cyan-100 text-cyan-800 border-cyan-300",
};

export default function SponsorsPage() {
  const [events, setEvents] = useState<Event[]>([]);
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<"grouped" | "table">("grouped");
  const [openEvents, setOpenEvents] = useState<string[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [filterEvent, setFilterEvent] = useState("all");
  const [filterTier, setFilterTier] = useState("all");
  const [filterChanged, setFilterChanged] = useState("all");

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [eventsRes, sponsorsRes] = await Promise.all([
        fetchWithAuth("/api/events?limit=100"),
        fetchWithAuth("/api/sponsors?limit=1000"),
      ]);

      if (eventsRes.ok) {
        const eventsData = await eventsRes.json();
        const evts = eventsData.data || [];
        setEvents(evts);
        setOpenEvents(evts.filter((e: Event) => e.status !== "Completed").map((e: Event) => String(e.id)));
      }

      if (sponsorsRes.ok) {
        const sponsorsData = await sponsorsRes.json();
        setSponsors(sponsorsData.data || []);
      }
    } catch (error) {
      console.error("Error loading sponsors data:", error);
    } finally {
      setLoading(false);
    }
  };

  const toggleEvent = (id: string) => {
    setOpenEvents((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  };

  const getEventSponsors = (eventId: string | number): Sponsor[] => {
    return sponsors.filter((sp) => String(sp.event_id) === String(eventId));
  };

  const filteredSponsors = useMemo(() => {
    return sponsors.filter((sp) => {
      if (searchQuery && !sp.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
      if (filterEvent !== "all" && String(sp.event_id) !== filterEvent) return false;
      if (filterTier !== "all" && sp.tier !== filterTier) return false;
      if (filterChanged === "changed" && !sp.changed) return false;
      if (filterChanged === "unchanged" && sp.changed) return false;
      return true;
    });
  }, [sponsors, searchQuery, filterEvent, filterTier, filterChanged]);

  // Get unique tiers for filter dropdown
  const uniqueTiers = useMemo(() => {
    const tiers = new Set(sponsors.map((s) => s.tier).filter(Boolean));
    return Array.from(tiers) as string[];
  }, [sponsors]);

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Sponsors</h1>
          <p className="text-muted-foreground">View sponsors organized by event. Changed sponsors are flagged.</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg border bg-muted p-1">
          <Button variant={view === "grouped" ? "default" : "ghost"} size="sm" onClick={() => setView("grouped")} className="gap-1.5">
            <LayoutList className="h-4 w-4" />
            Grouped
          </Button>
          <Button variant={view === "table" ? "default" : "ghost"} size="sm" onClick={() => setView("table")} className="gap-1.5">
            <TableIcon className="h-4 w-4" />
            Table
          </Button>
        </div>
      </div>

      {view === "table" && (
        <>
          <Card>
            <CardContent className="pt-4 pb-4">
              <div className="flex flex-wrap items-center gap-3">
                <Input placeholder="Search sponsor name..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="w-56" />
                <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={filterEvent} onChange={(e) => setFilterEvent(e.target.value)}>
                  <option value="all">All Events</option>
                  {events.map((evt) => (
                    <option key={evt.id} value={String(evt.id)}>{evt.name}</option>
                  ))}
                </select>
                <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={filterTier} onChange={(e) => setFilterTier(e.target.value)}>
                  <option value="all">All Tiers</option>
                  {uniqueTiers.map((tier) => (
                    <option key={tier} value={tier}>{tier}</option>
                  ))}
                </select>
                <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={filterChanged} onChange={(e) => setFilterChanged(e.target.value)}>
                  <option value="all">All Status</option>
                  <option value="changed">Changed Only</option>
                  <option value="unchanged">Unchanged Only</option>
                </select>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Sponsor</TableHead>
                    <TableHead>Event</TableHead>
                    <TableHead>Tier</TableHead>
                    <TableHead>Website</TableHead>
                    <TableHead>Last Updated</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredSponsors.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center text-muted-foreground py-8">No sponsors match your filters.</TableCell>
                    </TableRow>
                  ) : (
                    filteredSponsors.map((sp) => {
                      const event = events.find((e) => String(e.id) === String(sp.event_id));
                      return (
                        <TableRow key={sp.id} className={cn(sp.changed && "bg-destructive/5")}>
                          <TableCell className="font-medium">
                            <div className="flex items-center gap-2">
                              <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">
                                {sp.name.charAt(0)}
                              </div>
                              {sp.name}
                            </div>
                          </TableCell>
                          <TableCell className="text-sm">{event?.name || `Event #${sp.event_id}`}</TableCell>
                          <TableCell>
                            {sp.tier ? (
                              <Badge className={tierColors[sp.tier] || "bg-gray-100 text-gray-600 border-gray-300"} variant="outline">{sp.tier}</Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">-</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {sp.website_url ? (
                              <a href={sp.website_url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1 text-sm">
                                Visit <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <span className="text-xs text-muted-foreground">-</span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">{sp.updated_at ? new Date(sp.updated_at).toLocaleDateString() : "-"}</TableCell>
                          <TableCell>
                            {sp.changed ? (
                              <Badge variant="destructive" className="text-xs gap-1"><AlertCircle className="h-3 w-3" />Changed</Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">No changes</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}

      {view === "grouped" && (
        <>
          <Card>
            <CardContent className="pt-4 pb-4">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex-1">
                  <label className="text-sm font-medium text-muted-foreground">Select Sponsors</label>
                  <select className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm mt-1" value={filterEvent} onChange={(e) => setFilterEvent(e.target.value)}>
                    <option value="all">All Sponsors</option>
                    {events.map((evt) => (
                      <option key={evt.id} value={String(evt.id)}>From {evt.name}</option>
                    ))}
                  </select>
                </div>
                <div className="flex-1">
                  <label className="text-sm font-medium text-muted-foreground">Search</label>
                  <Input
                    placeholder="Search sponsor name..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="mt-1"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="space-y-4">
          {sponsors.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center">
                <p className="text-muted-foreground">No sponsors found. Create events and scrape sponsors to see them here.</p>
              </CardContent>
            </Card>
          ) : (
            filteredSponsors.map((sponsor) => {
              const event = events.find((e) => String(e.id) === String(sponsor.event_id));
              return (
                <Card key={sponsor.id} className={cn("border", sponsor.changed )}>
                  <CardContent className="pt-4 pb-4">
                    <div className="space-y-4">
                      {/* Header: Avatar and Title */}
                      <div className="flex items-start gap-2">
                        <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-lg font-bold text-muted-foreground flex-shrink-0">
                          {sponsor.name.charAt(0).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <h3 className="text-m font-semibold text-foreground">
                              {sponsor.name}
                            </h3>
                            {/* {sponsor.changed && (
                              <Badge
                                variant="destructive"
                                className="text-xs gap-1"
                              >
                                <AlertCircle className="h-3 w-3" />
                                Changed
                              </Badge>
                            )} */}
                          </div>
                          {/* Links */}
                          <div className="flex flex-wrap gap-3 text-sm">
                            {sponsor.website_url && (
                              <a
                                href={sponsor.website_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-primary hover:underline"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                Website
                              </a>
                            )}
                            {sponsor.logo_url && (
                              <a
                                href={sponsor.logo_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-primary hover:underline"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                LinkedIn
                              </a>
                            )}
                          </div>
                        </div>
                        {/* Right side: Tier and Date */}
                        {/* <div className="flex flex-col items-end gap-2">
                          {sponsor.tier && (
                            <Badge
                              className={cn(
                                tierColors[sponsor.tier] ||
                                  "bg-gray-100 text-gray-600",
                                "text-xs",
                              )}
                            >
                              {sponsor.tier}
                            </Badge>
                          )}
                          {sponsor.updated_at && (
                            <span className="text-xs text-muted-foreground">
                              {new Date(
                                sponsor.updated_at,
                              ).toLocaleDateString()}
                            </span>
                          )}
                        </div> */}
                        <div className="flex flex-wrap gap-2  items-end">
                          <Button
                            variant="secondary"
                            size="sm"
                            className="text-xs border"
                          >
                            ✓ Auto-refresh On
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            className="text-xs border px-2 py-1"
                          >
                            🔀 Merge Duplicate
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            className="text-xs border px-2 py-1"
                          >
                            ✨ AI Populate
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            className="text-xs border px-2 py-1"
                          >
                            ✎ Edit Profile
                          </Button>
                        </div>
                      </div>

                      {/* Event Participation */}
                      <div className="border rounded-sm p-1 bg-muted ">
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex items-center gap-2">
                            <Calendar className="h-4 w-4 text-muted-foreground" />
                            <span className="font-medium text-sm text-foreground">
                              {event?.name || `Event #${sponsor.event_id}`}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {sponsor.tier && (
                              <Badge
                                className={cn(
                                  tierColors[sponsor.tier] ||
                                    "bg-red-100 text-gray-600",
                                  "text-xs",
                                )}
                              >
                                {sponsor.tier}
                              </Badge>
                            )}
                            {sponsor.updated_at && (
                              <span className="text-xs text-muted-foreground">
                                {new Date(
                                  sponsor.updated_at,
                                ).toLocaleDateString()}
                              </span>
                            )}
                            {sponsor.changed && (
                              <Badge
                                variant="destructive"
                                className="text-xs"
                              >
                                Changed
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Action Buttons */}
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
          </div>
        </>
      )}
    </div>
  );
}
