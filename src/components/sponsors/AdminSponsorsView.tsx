"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { ExternalLink, AlertCircle, Calendar } from "lucide-react";
import { cn, fetchWithAuth } from "@/lib/utils";
import { EventPagination } from "@/components/events/EventPagination";
import { SponsorsPageHeader } from "./SponsorsPageHeader";
import { SponsorsFilters } from "./SponsorsFilters";

const ITEMS_PER_PAGE = 10;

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

interface EventOption {
  id: string | number;
  name: string;
}

interface PaginationData {
  page: number;
  total: number;
  totalPages: number;
}

const tierColors: Record<string, string> = {
  Gold: "bg-yellow-100 text-yellow-800 border-yellow-300",
  Silver: "bg-gray-100 text-gray-600 border-gray-300",
  Bronze: "bg-orange-100 text-orange-800 border-orange-300",
  Platinum: "bg-purple-100 text-purple-800 border-purple-300",
  Diamond: "bg-cyan-100 text-cyan-800 border-cyan-300",
};

export function AdminSponsorsView() {
  // Data
  const [events, setEvents] = useState<EventOption[]>([]);
  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [loading, setLoading] = useState(true);

  // Pagination
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState<PaginationData>({
    page: 1,
    total: 0,
    totalPages: 0,
  });

  // View & filters
  const [view, setView] = useState<"grouped" | "table">("grouped");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterEvent, setFilterEvent] = useState("all");
  const [filterTier, setFilterTier] = useState("all");
  const [filterChanged, setFilterChanged] = useState("all");

  // Load events for dropdown (once on mount)
  useEffect(() => {
    const loadEvents = async () => {
      try {
        const res = await fetchWithAuth("/api/events?limit=100");
        if (res.ok) {
          const data = await res.json();
          const raw: EventOption[] = data.data || [];
          const seen = new Set<string>();
          const deduped = raw.filter((e) => {
            const key = String(e.id);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          setEvents(deduped);
        }
      } catch (error) {
        console.error("Failed to load events:", error);
      }
    };
    loadEvents();
  }, []);

  // Load sponsors with server-side pagination + filters
  const loadSponsors = useCallback(
    async (currentPage: number) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        params.append("limit", String(ITEMS_PER_PAGE));
        params.append("page", String(currentPage));

        if (filterEvent !== "all") {
          params.append("event_id", filterEvent);
        }
        if (filterTier !== "all") {
          params.append("tier", filterTier);
        }
        if (filterChanged === "changed") {
          params.append("changed", "true");
        } else if (filterChanged === "unchanged") {
          params.append("changed", "false");
        }

        const url = `/api/sponsors?${params.toString()}`;
        const res = await fetchWithAuth(url);

        if (res.ok) {
          const data = await res.json();
          const total = data.pagination?.total ?? 0;
          const limit = data.pagination?.limit ?? ITEMS_PER_PAGE;
          const totalPages = total > 0 ? Math.ceil(total / limit) : 0;

          setSponsors(data.data || []);
          setPagination({
            page: data.pagination?.page ?? 1,
            total,
            totalPages,
          });
          setPage(currentPage);
        } else {
          setSponsors([]);
          setPagination({ page: 1, total: 0, totalPages: 0 });
        }
      } catch (error) {
        console.error("Failed to load sponsors:", error);
        setSponsors([]);
        setPagination({ page: 1, total: 0, totalPages: 0 });
      } finally {
        setLoading(false);
      }
    },
    [filterEvent, filterTier, filterChanged]
  );

  // Load on mount and reload when filters change
  useEffect(() => {
    loadSponsors(1);
  }, [loadSponsors, filterEvent, filterTier, filterChanged]);

  // Client-side search filter
  const filteredSponsors = useMemo(() => {
    if (!searchQuery) return sponsors;
    return sponsors.filter((sp) =>
      sp.name.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [sponsors, searchQuery]);

  // Unique tiers for dropdown
  const uniqueTiers = useMemo(() => {
    const tiers = new Set(sponsors.map((s) => s.tier).filter(Boolean));
    return Array.from(tiers) as string[];
  }, [sponsors]);

  const handlePageChange = (newPage: number) => {
    loadSponsors(newPage);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-64px)] overflow-hidden">
      {/* Fixed header */}
      <div className="flex-none px-6 pt-6 pb-4 border-b bg-background">
        <SponsorsPageHeader
          title="Sponsors Profiles"
          description="Review, deduplicate, and enrich sponsor profiles fetched from events."
          view={view}
          onViewChange={setView}
        />
      </div>

      {/* Fixed filters */}
      <div className="flex-none px-6 py-4 border-b bg-muted/5">
        <SponsorsFilters
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          filterEvent={filterEvent}
          onEventChange={setFilterEvent}
          events={events}
          filterTier={filterTier}
          onTierChange={setFilterTier}
          uniqueTiers={uniqueTiers}
          filterChanged={filterChanged}
          onChangedChange={setFilterChanged}
          layout={view === "table" ? "horizontal" : "grouped-panel"}
        />
      </div>

      {/* Scrollable content area */}
      <div className="flex-1 min-h-0 overflow-hidden px-6 py-4">
        <div className="h-full overflow-y-auto">
          {/* Table View */}
          {view === "table" && (
            <Table>
              <TableHeader className="sticky top-0 z-20 bg-background border-b"
                style={{
                  position: 'sticky',
                  top: 0,
                  boxShadow: '0 1px 2px 0 rgba(0, 0, 0, 0.05)'
                }}
              >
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
              {loading ? (
                Array.from({ length: ITEMS_PER_PAGE }).map((_, i) => (
                  <TableRow key={`skeleton-${i}`}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <Skeleton className="h-8 w-8 rounded" />
                        <Skeleton className="h-4 w-24" />
                      </div>
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-32" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-6 w-16" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-20" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-6 w-20" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredSponsors.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                    No sponsors match your filters.
                  </TableCell>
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
                          <Badge
                            className={tierColors[sp.tier] || "bg-gray-100 text-gray-600 border-gray-300"}
                            variant="outline"
                          >
                            {sp.tier}
                          </Badge>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {sp.website_url ? (
                          <a
                            href={sp.website_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-primary hover:underline inline-flex items-center gap-1 text-sm"
                          >
                            Visit <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {sp.updated_at ? new Date(sp.updated_at).toLocaleDateString() : "-"}
                      </TableCell>
                      <TableCell>
                        {sp.changed ? (
                          <Badge variant="destructive" className="text-xs gap-1">
                            <AlertCircle className="h-3 w-3" />
                            Changed
                          </Badge>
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
          )}

          {/* Grouped View */}
          {view === "grouped" && (
          <div className="space-y-4">
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <Card key={i}>
                  <CardContent className="pt-4 pb-4">
                    <Skeleton className="h-24 w-full rounded" />
                  </CardContent>
                </Card>
              ))
            ) : filteredSponsors.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center">
                  <p className="text-muted-foreground">
                    No sponsors found. Create events and scrape sponsors to see them here.
                  </p>
                </CardContent>
              </Card>
            ) : (
              filteredSponsors.map((sponsor) => {
                const event = events.find((e) => String(e.id) === String(sponsor.event_id));
                return (
                  <Card key={sponsor.id} className={cn("border")}>
                    <CardContent className="pt-4 pb-4">
                      <div className="space-y-4">
                        <div className="flex items-start gap-2">
                          <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-lg font-bold text-muted-foreground flex-shrink-0">
                            {sponsor.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="flex-1 min-w-0">
                            <h3 className="text-m font-semibold text-foreground">{sponsor.name}</h3>
                            <div className="flex flex-wrap gap-3 text-sm mt-2">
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
                                  Logo
                                </a>
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2 items-end">
                            <Button variant="secondary" size="sm" className="text-xs border">
                              ✓ Auto-refresh On
                            </Button>
                            <Button variant="secondary" size="sm" className="text-xs border px-2 py-1">
                              🔀 Merge Duplicate
                            </Button>
                            <Button variant="secondary" size="sm" className="text-xs border px-2 py-1">
                              ✨ AI Populate
                            </Button>
                            <Button variant="secondary" size="sm" className="text-xs border px-2 py-1">
                              ✎ Edit Profile
                            </Button>
                          </div>
                        </div>

                        <div className="border rounded-sm p-1 bg-muted">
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
                                    tierColors[sponsor.tier] || "bg-red-100 text-gray-600",
                                    "text-xs"
                                  )}
                                >
                                  {sponsor.tier}
                                </Badge>
                              )}
                              {sponsor.updated_at && (
                                <span className="text-xs text-muted-foreground">
                                  {new Date(sponsor.updated_at).toLocaleDateString()}
                                </span>
                              )}
                              {sponsor.changed && (
                                <Badge variant="destructive" className="text-xs">
                                  Changed
                                </Badge>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </div>
        )}
        </div>
      </div>

      {/* Fixed pagination footer */}
      {!loading && pagination.total > 0 && (
        <div className="flex-none border-t bg-muted/20 px-6 py-3">
          <EventPagination
            page={page}
            totalPages={pagination.totalPages}
            totalItems={pagination.total}
            itemsPerPage={ITEMS_PER_PAGE}
            onPageChange={handlePageChange}
          />
        </div>
      )}
    </div>
  );
}
