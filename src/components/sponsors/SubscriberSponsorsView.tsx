"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ExternalLink,
  Calendar,
  Loader2,
  Tag,
  ChevronDown,
  ChevronUp,
  Globe,
  Mail,
  SquareArrowOutUpRight,
} from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, fetchWithAuth } from "@/lib/utils";
import { SponsorsPageHeader } from "./SponsorsPageHeader";
import { SponsorsFilters } from "./SponsorsFilters";
import { sponsorsApiUrl } from "@/lib/sponsorsApi";
import { EventPagination } from "@/components/events/EventPagination";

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
  description?: string;
  changed: boolean;
  created_at: string;
  updated_at: string;
  event_name?: string;
  status?: string;
}

const tierColors: Record<string, string> = {
  Gold: "bg-yellow-100 text-yellow-800 border-yellow-300",
  Silver: "bg-gray-100 text-gray-600 border-gray-300",
  Bronze: "bg-orange-100 text-orange-800 border-orange-300",
  Platinum: "bg-purple-100 text-purple-800 border-purple-300",
  Diamond: "bg-cyan-100 text-cyan-800 border-cyan-300",
};

const getTierColor = (tier: string | null | undefined) => {
  if (!tier) return "bg-gray-100 text-gray-600 border-gray-300";
  const lower = tier.toLowerCase();
  const match = Object.keys(tierColors).find((key) =>
    lower.includes(key.toLowerCase()),
  );
  return match
    ? tierColors[match]
    : "bg-gray-100 text-gray-600 border-gray-300";
};

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const DEFAULT_PAGE_SIZE = PAGE_SIZE_OPTIONS[0];

export function SubscriberSponsorsView() {
  const [events, setEvents] = useState<Event[]>([]);
  const [view, setView] = useState<"grouped" | "table">("grouped");

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterEvent, setFilterEvent] = useState("all");
  const [filterTier, setFilterTier] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [selectedSponsors, setSelectedSponsors] = useState<string[]>([]);
  const [sponsorOptions, setSponsorOptions] = useState<string[]>([]);
  const [sponsorsOptionsPage, setSponsorsOptionsPage] = useState(1);
  const [sponsorsOptionsHasMore, setSponsorsOptionsHasMore] = useState(true);
  const [sponsorsOptionsLoadingMore, setSponsorsOptionsLoadingMore] =
    useState(false);
  const [expandedSponsors, setExpandedSponsors] = useState<Set<number>>(
    new Set(),
  );

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(id);
  }, [searchQuery]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage(1);
  }, [debouncedSearch, filterEvent, filterTier, selectedSponsors, pageSize]);

  const subscriberQueryString = useMemo(() => {
    const query = new URLSearchParams();
    query.set("page", String(page));
    query.set("limit", String(pageSize));
    if (selectedSponsors.length > 0)
      query.set("sponsors", selectedSponsors.join(","));
    if (debouncedSearch) query.set("search", debouncedSearch);
    return query.toString();
  }, [page, pageSize, selectedSponsors, debouncedSearch]);

  const {
    data: subscriberData,
    isLoading,
    isFetching,
  } = useQuery({
    queryKey: ["subscriber-sponsors", subscriberQueryString],
    queryFn: async () => {
      const res = await fetchWithAuth(
        sponsorsApiUrl("subscriber", subscriberQueryString),
      );
      if (!res.ok)
        return { sponsors: [], pagination: { total: 0, totalPages: 0 } };
      return res.json();
    },
    placeholderData: (prev) => prev,
  });

  // Show the loader on the first load AND on any refetch (page/filter/search change),
  // since placeholderData keeps isLoading false while a new page is being fetched.
  const loading = isLoading || isFetching;

  const sponsors: Sponsor[] = subscriberData?.sponsors || [];
  const pagination = {
    total: subscriberData?.pagination?.total ?? 0,
    totalPages: subscriberData?.pagination?.totalPages ?? 0,
  };

  // Build the event-filter options from whatever sponsors we have for this page.
  useEffect(() => {
    const rows = (subscriberData?.sponsors || []) as Array<{
      event_id: string | number;
      event_name?: string;
      status?: string;
    }>;
    if (rows.length === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEvents((prev) => {
      const byId = new Map<string, Event>();
      prev.forEach((e) => byId.set(String(e.id), e));
      rows.forEach((r) => {
        const id = r.event_id;
        const name = r.event_name || `Event #${id}`;
        const status = r.status || "";
        const key = String(id);
        if (!byId.has(key)) byId.set(key, { id, name, status });
      });
      return Array.from(byId.values());
    });
  }, [subscriberData]);

  const loadMoreSponsorOptions = useCallback(async () => {
    if (sponsorsOptionsLoadingMore || !sponsorsOptionsHasMore) return;
    setSponsorsOptionsLoadingMore(true);
    try {
      const query = new URLSearchParams();
      query.set("page", String(sponsorsOptionsPage));
      query.set("limit", "50");
      const res = await fetchWithAuth(
        sponsorsApiUrl("subscriber", query),
      );
      if (!res.ok) return;
      const data = await res.json();
      const rows: any[] = data.sponsors || [];
      const nextNames = rows
        .map((r) => String(r.mapped_sponsor_name || r.name || "").trim())
        .filter(Boolean);

      setSponsorOptions((prev) => {
        const set = new Set(prev);
        nextNames.forEach((n) => set.add(n));
        return Array.from(set).sort((a, b) => a.localeCompare(b));
      });

      // Also incrementally build event dropdown options from the same API response
      setEvents((prev) => {
        const byId = new Map<string, Event>();
        prev.forEach((e) => byId.set(String(e.id), e));
        rows.forEach((r) => {
          const id = r.event_id;
          const name = r.event_name || `Event #${id}`;
          const status = r.status || "";
          const key = String(id);
          if (!byId.has(key)) byId.set(key, { id, name, status });
        });
        return Array.from(byId.values());
      });

      const totalPages: number = data.pagination?.totalPages ?? 0;
      const nextPage = sponsorsOptionsPage + 1;
      setSponsorsOptionsPage(nextPage);
      setSponsorsOptionsHasMore(
        totalPages > 0 ? nextPage <= totalPages : rows.length > 0,
      );
    } catch (error) {
      console.error("Error loading sponsor options:", error);
    } finally {
      setSponsorsOptionsLoadingMore(false);
    }
  }, [sponsorsOptionsHasMore, sponsorsOptionsLoadingMore, sponsorsOptionsPage]);

  useEffect(() => {
    // initial load for dropdown options
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadMoreSponsorOptions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const allFilteredSponsors = useMemo(() => {
    return sponsors.filter((sp) => {
      if (filterEvent !== "all" && String(sp.event_id) !== filterEvent)
        return false;
      if (filterTier !== "all" && sp.tier !== filterTier) return false;
      return true;
    });
  }, [sponsors, filterEvent, filterTier]);

  const paginatedSponsors = allFilteredSponsors;

  const uniqueTiers = useMemo(() => {
    const tiers = new Set(sponsors.map((s) => s.tier).filter(Boolean));
    return Array.from(tiers) as string[];
  }, [sponsors]);

  const sponsorEventCounts = useMemo(() => {
    const map = new Map<number, Set<string | number>>();
    sponsors.forEach((sp) => {
      const eventIds = map.get(sp.id) || new Set<string | number>();
      eventIds.add(sp.event_id);
      map.set(sp.id, eventIds);
    });
    return new Map<number, number>(
      Array.from(map.entries()).map(([id, set]) => [id, set.size]),
    );
  }, [sponsors]);

  const toggleSponsorExpanded = (id: number) => {
    setExpandedSponsors((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const formatDate = (value: string | undefined) => {
    if (!value) return "";
    return new Date(value).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "2-digit",
    });
  };

  return (
    <div className="flex flex-col h-[calc(100dvh-64px)] overflow-y-auto">
      {/* Fixed header */}
      <div className="flex-none px-6 pt-6 pb-4 border-b bg-background">
        <SponsorsPageHeader
          title="Sponsors Profiles" 
          description="View detailed profiles for sponsors across your accessible events."
          view={view}
          onViewChange={setView}
        />
      </div>

      {/* Fixed filters */}
      <div className="flex-none px-6 py-4 border-b bg-muted/5">
        <SponsorsFilters
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          sponsorOptions={sponsorOptions}
          selectedSponsors={selectedSponsors}
          onSelectedSponsorsChange={setSelectedSponsors}
          onLoadMoreSponsors={loadMoreSponsorOptions}
          sponsorsHasMore={sponsorsOptionsHasMore}
          sponsorsLoadingMore={sponsorsOptionsLoadingMore}
          filterEvent={filterEvent}
          onEventChange={setFilterEvent}
          events={events}
          filterTier={filterTier}
          onTierChange={setFilterTier}
          uniqueTiers={uniqueTiers}
          layout={view === "table" ? "horizontal" : "grouped-panel"}
        />
      </div>

      {/* Scrollable content area */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <div className="h-full overflow-y-auto px-6 py-4">
          {loading ? (
            <div className="flex items-center justify-center py-24">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : null}

          {/* Table View */}
          {/* {view === "table" && (
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-background shadow-sm">
                <TableRow>
                  <TableHead>Sponsor</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead>Website</TableHead>
                  <TableHead>Last Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedSponsors.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="text-center text-muted-foreground py-8"
                    >
                      No sponsors match your filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedSponsors.map((sp: any) => {
                    const event = events.find(
                      (e) => String(e.id) === String(sp.event_id),
                    );
                    return (
                      <TableRow key={sp.id}>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2">
                            <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">
                              {sp.name.charAt(0)}
                            </div>
                            {sp.name}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {sp?.event_name || `Event #${sp.event_id}`}
                        </TableCell>
                        <TableCell>
                          {sp.tier ? (
                            <Badge
                              className={getTierColor(sp.tier)}
                              variant="outline"
                            >
                              {sp.tier}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              -
                            </span>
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
                            <span className="text-xs text-muted-foreground">
                              -
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {sp.updated_at ? formatDate(sp.updated_at) : "-"}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          )} */}

          {/* Grouped View */}
          {!loading && view === "grouped" && (
            <div className="space-y-4">
              {paginatedSponsors.length === 0 ? (
                <Card>
                  <CardContent className="py-8 text-center">
                    <p className="text-muted-foreground">
                      No sponsors match your filters.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                paginatedSponsors.map((sponsor: any) => {
                  const event = events.find(
                    (e) => String(e.id) === String(sponsor.event_id),
                  );
                  return (
                    <Card key={sponsor.id} className={cn("border")}>
                      <CardContent className="pt-4 pb-4">
                        <div className="space-y-4">
                          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                            <div className="flex items-start gap-2">
                              <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-lg font-bold text-muted-foreground flex-shrink-0">
                                {sponsor.name.charAt(0).toUpperCase()}
                              </div>
                              <div className="flex-1 min-w-0">
                                <h3 className="text-m font-[600]  text-foreground">
                                  {sponsor.name}
                                </h3>
                                <div className="flex flex-wrap gap-3 text-sm mt-2">
                                  {/* {sponsor.website_url ? ( */}
                                  {sponsor.website_url && (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <a
                                          href={sponsor.website_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-primary hover:underline transition-colors cursor-pointer"
                                        >
                                          <Globe className="h-3.5 w-3.5" />

                                          {sponsor.website_url.replace(
                                            /^https?:\/\//,
                                            "",
                                          )}

                                          <ExternalLink className="h-3.5 w-3.5" />
                                        </a>
                                      </TooltipTrigger>

                                      <TooltipContent>
                                        <p className="max-w-[250px] break-all">
                                          {sponsor.website_url}
                                        </p>
                                      </TooltipContent>
                                    </Tooltip>
                                  )}

                                  {sponsor?.linkdinUrl ? (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <a
                                          href={sponsor.linkdinUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-primary hover:underline transition-colors cursor-pointer"
                                        >
                                          LinkedIn
                                          <ExternalLink className="h-3.5 w-3.5" />
                                        </a>
                                      </TooltipTrigger>

                                      <TooltipContent>
                                        <p className="max-w-[400px] break-all">
                                          {sponsor.linkdinUrl}
                                        </p>
                                      </TooltipContent>
                                    </Tooltip>
                                  ) : (
                                    <div className="inline-flex items-center  gap-1 text-primary">
                                      LinkedIn
                                      <ExternalLink className="h-3.5 w-3.5" />
                                    </div>
                                  )}
                                  {sponsor.contactEmail && (
                                    <a
                                      href={`mailto:${sponsor.contactEmail}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-primary hover:underline"
                                    >
                                      <Mail className="h-3.5 w-3.5" />
                                      {sponsor.contactEmail}
                                      <ExternalLink className="h-3.5 w-3.5" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center justify-end">
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-9 gap-1"
                                onClick={() =>
                                  toggleSponsorExpanded(sponsor.id)
                                }
                              >
                                {expandedSponsors.has(sponsor.id) ? (
                                  <>
                                    <ChevronUp className="h-4 w-4" />
                                    Hide Profile
                                  </>
                                ) : (
                                  <>
                                    <ChevronDown className="h-4 w-4" />
                                    View Profile
                                  </>
                                )}
                              </Button>
                            </div>
                          </div>
                          <div className="text-sm font-bold text-foreground text-muted-foreground text-foreground">
                            Event Participation (
                            {sponsorEventCounts.get(sponsor.id) ?? 1})
                          </div>
                          {expandedSponsors.has(sponsor.id) && (
                            <div className="rounded-lg border bg-white p-4 text-sm text-slate-700">
                              {sponsor.description ||
                                "No profile description available."}
                            </div>
                          )}

                          <div className="border rounded-sm p-4 bg-muted">
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                              <div className="space-y-2">
                                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                  <Calendar className="h-4 w-4" />
                                  <span className="text-sm font-[600] text-black">
                                    {sponsor?.event_name ||
                                      `Event #${sponsor.event_id}`}
                                  </span>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-end gap-2">
                                {sponsor.tier ? (
                                  <div
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold",
                                      getTierColor(sponsor.tier),
                                    )}
                                  >
                                    <Tag className="h-3.5 w-3.5" />
                                    {sponsor.tier}
                                  </div>
                                ) : (
                                  <span className="text-xs text-muted-foreground">
                                    No tier
                                  </span>
                                )}
                                <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
                                  Updated {formatDate(sponsor.updated_at)}
                                </span>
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
      {pagination.totalPages > 0 && (
        <div className="flex-none border-t bg-muted/20 px-6 py-3">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">
                Rows per page
              </span>
              <Select
                value={String(pageSize)}
                onValueChange={(value) => setPageSize(Number(value))}
              >
                <SelectTrigger className="h-8 w-[80px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <SelectItem key={size} value={String(size)}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex-1 min-w-[200px]">
              <EventPagination
                page={page}
                totalPages={pagination.totalPages}
                totalItems={pagination.total}
                itemsPerPage={pageSize}
                onPageChange={setPage}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
