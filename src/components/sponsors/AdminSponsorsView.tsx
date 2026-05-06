"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ExternalLink,
  AlertCircle,
  Calendar,
  ShieldCheck,
  ShieldOff,
  Pencil,
  GitMerge,
  Sparkles,
  Loader2,
  Mail,
  Globe,
  SquareArrowOutUpRight,
  Newspaper,
} from "lucide-react";
import { cn, fetchWithAuth } from "@/lib/utils";
import { EventPagination } from "@/components/events/EventPagination";
import { SponsorsPageHeader } from "./SponsorsPageHeader";
import { SponsorsFilters } from "./SponsorsFilters";

const ITEMS_PER_PAGE = 10;
const MERGE_DROPDOWN_LIMIT = 20;

interface Sponsor {
  id: number;
  event_id: number;
  name: string;
  logo_url: string | null;
  tier: string | null;
  website_url: string | null;
  changed: boolean;
  auto_refresh?: boolean;
  linkdinUrl?: string | null;
  contactEmail?: string | null;
  description?: string | null;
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
    [filterEvent, filterTier, filterChanged],
  );

  // Load on mount and reload when filters change
  useEffect(() => {
    loadSponsors(1);
  }, [loadSponsors, filterEvent, filterTier, filterChanged]);

  // Client-side search filter
  const filteredSponsors = useMemo(() => {
    if (!searchQuery) return sponsors;
    return sponsors.filter((sp) =>
      sp.name.toLowerCase().includes(searchQuery.toLowerCase()),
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

  // Toggle auto_refresh for a sponsor
  const [togglingId, setTogglingId] = useState<number | null>(null);

  // Merge Duplicate modal
  const [mergingSponsor, setMergingSponsor] = useState<Sponsor | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>("");
  const [mergeLoading, setMergeLoading] = useState(false);
  const [mergeDropdownQuery, setMergeDropdownQuery] = useState("");
  const [mergeDropdownPage, setMergeDropdownPage] = useState(1);
  const [mergeDropdownSponsors, setMergeDropdownSponsors] = useState<Sponsor[]>(
    [],
  );
  const [mergeDropdownTotalPages, setMergeDropdownTotalPages] = useState(1);
  const [mergeDropdownLoading, setMergeDropdownLoading] = useState(false);
  const [mergeDropdownLoadingMore, setMergeDropdownLoadingMore] =
    useState(false);

  // Edit Profile modal
  const [editingSponsor, setEditingSponsor] = useState<Sponsor | null>(null);
  const [editForm, setEditForm] = useState({
    linkdinUrl: "",
    contactEmail: "",
    logo_url: "",
    description: "",
  });
  const [editLoading, setEditLoading] = useState(false);

  const openMergeModal = (sponsor: Sponsor) => {
    setMergingSponsor(sponsor);
    setMergeTargetId("");
    setMergeDropdownQuery("");
    setMergeDropdownSponsors([]);
    setMergeDropdownPage(1);
    setMergeDropdownTotalPages(1);
  };

  const closeMergeModal = () => {
    setMergingSponsor(null);
    setMergeTargetId("");
    setMergeDropdownQuery("");
    setMergeDropdownSponsors([]);
    setMergeDropdownPage(1);
    setMergeDropdownTotalPages(1);
  };

  const loadMergeDropdownSponsors = useCallback(
    async (pageNumber = 1, append = false) => {
      if (append) {
        setMergeDropdownLoadingMore(true);
      } else {
        setMergeDropdownLoading(true);
      }

      try {
        const params = new URLSearchParams();
        params.append("limit", String(MERGE_DROPDOWN_LIMIT));
        params.append("page", String(pageNumber));

        const res = await fetchWithAuth(`/api/sponsors?${params.toString()}`);
        if (res.ok) {
          const data = await res.json();
          const total = data.pagination?.total ?? 0;
          const limit = data.pagination?.limit ?? MERGE_DROPDOWN_LIMIT;
          const totalPages = total > 0 ? Math.ceil(total / limit) : 1;

          setMergeDropdownSponsors((prev) =>
            append ? [...prev, ...(data.data || [])] : data.data || [],
          );
          setMergeDropdownTotalPages(totalPages);
          setMergeDropdownPage(pageNumber);
        } else if (!append) {
          setMergeDropdownSponsors([]);
        }
      } catch (error) {
        console.error("Failed to load merge dropdown sponsors:", error);
        if (!append) {
          setMergeDropdownSponsors([]);
        }
      } finally {
        setMergeDropdownLoading(false);
        setMergeDropdownLoadingMore(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!mergingSponsor) return;

    setMergeDropdownQuery("");
    setMergeDropdownSponsors([]);
    setMergeDropdownPage(1);
    setMergeDropdownTotalPages(1);
    loadMergeDropdownSponsors(1, false);
  }, [mergingSponsor, loadMergeDropdownSponsors]);

  const handleMergeDropdownScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const target = event.currentTarget;
    if (mergeDropdownLoadingMore || mergeDropdownLoading) return;
    if (mergeDropdownPage >= mergeDropdownTotalPages) return;

    if (target.scrollTop + target.clientHeight >= target.scrollHeight - 24) {
      loadMergeDropdownSponsors(mergeDropdownPage + 1, true);
    }
  };

  const mergeDropdownVisibleSponsors = useMemo(
    () =>
      mergeDropdownSponsors
        .filter((s) => s.id !== mergingSponsor?.id)
        .filter((s) =>
          s.name.toLowerCase().includes(mergeDropdownQuery.toLowerCase()),
        ),
    [mergeDropdownSponsors, mergingSponsor, mergeDropdownQuery],
  );

  const handleMerge = async () => {
    if (!mergingSponsor || !mergeTargetId) return;

    const targetSponsor = sponsors.find((s) => String(s.id) === mergeTargetId);
    if (!targetSponsor) return;

    setMergeLoading(true);
    try {
      const res = await fetchWithAuth("/api/sponsor-mappings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          received_name: mergingSponsor.name,
          mapped_name: targetSponsor.name,
          received_sponsor_id: mergingSponsor.id,
          mapped_sponsor_id: targetSponsor.id,
        }),
      });

      if (res.ok) {
        closeMergeModal();
        loadSponsors(page);
      } else {
        const err = await res.json();
        console.error("Merge failed:", err);
      }
    } catch (error) {
      console.error("Merge failed:", error);
    } finally {
      setMergeLoading(false);
    }
  };

  const openEditModal = (sponsor: Sponsor) => {
    setEditingSponsor(sponsor);
    setEditForm({
      linkdinUrl: sponsor.linkdinUrl || "",
      contactEmail: sponsor.contactEmail || "",
      logo_url: sponsor.logo_url || "",
      description: sponsor.description || "",
    });
  };

  const closeEditModal = () => {
    setEditingSponsor(null);
    setEditForm({
      linkdinUrl: "",
      contactEmail: "",
      logo_url: "",
      description: "",
    });
  };

  const handleEditSave = async () => {
    if (!editingSponsor) return;

    setEditLoading(true);
    try {
      const res = await fetchWithAuth("/api/sponsors", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingSponsor.id,
          name: editingSponsor.name,
          tier: editingSponsor.tier,
          website_url: editingSponsor.website_url,
          changed: editingSponsor.changed,
          linkdinUrl: editForm.linkdinUrl,
          contactEmail: editForm.contactEmail,
          logo_url: editForm.logo_url,
          description: editForm.description,
        }),
      });

      if (res.ok) {
        closeEditModal();
        loadSponsors(page);
      } else {
        const err = await res.json();
        console.error("Edit failed:", err);
      }
    } catch (error) {
      console.error("Edit failed:", error);
    } finally {
      setEditLoading(false);
    }
  };

  const handleToggleAutoRefresh = async (
    sponsorId: number,
    currentValue: boolean,
  ) => {
    setTogglingId(sponsorId);
    const newValue = !currentValue;

    // Optimistic update
    setSponsors((prev) =>
      prev.map((sp) =>
        sp.id === sponsorId ? { ...sp, auto_refresh: newValue } : sp,
      ),
    );

    try {
      const res = await fetchWithAuth("/api/sponsors", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: sponsorId, auto_refresh: newValue }),
      });

      if (!res.ok) {
        // Revert on failure
        setSponsors((prev) =>
          prev.map((sp) =>
            sp.id === sponsorId ? { ...sp, auto_refresh: currentValue } : sp,
          ),
        );
        const error = await res.json();
        console.error("Failed to toggle auto_refresh:", error);
      }
    } catch (error) {
      // Revert on error
      setSponsors((prev) =>
        prev.map((sp) =>
          sp.id === sponsorId ? { ...sp, auto_refresh: currentValue } : sp,
        ),
      );
      console.error("Failed to toggle auto_refresh:", error);
    } finally {
      setTogglingId(null);
    }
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
              <TableHeader
                className="sticky top-0 z-20 bg-background border-b"
                style={{
                  position: "sticky",
                  top: 0,
                  boxShadow: "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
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
                    <TableCell
                      colSpan={6}
                      className="text-center text-muted-foreground py-8"
                    >
                      No sponsors match your filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredSponsors.map((sp) => {
                    const event = events.find(
                      (e) => String(e.id) === String(sp.event_id),
                    );
                    return (
                      <TableRow
                        key={sp.id}
                        className={cn(sp.changed && "bg-destructive/5")}
                      >
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2">
                            <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground">
                              {sp.name.charAt(0)}
                            </div>
                            {sp.name}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">
                          {event?.name || `Event #${sp.event_id}`}
                        </TableCell>
                        <TableCell>
                          {sp.tier ? (
                            <Badge
                              className={
                                tierColors[sp.tier] ||
                                "bg-gray-100 text-gray-600 border-gray-300"
                              }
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
                          {sp.updated_at
                            ? new Date(sp.updated_at).toLocaleDateString()
                            : "-"}
                        </TableCell>
                        <TableCell>
                          {sp.changed ? (
                            <Badge
                              variant="destructive"
                              className="text-xs gap-1"
                            >
                              <AlertCircle className="h-3 w-3" />
                              Changed
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              No changes
                            </span>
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
                      No sponsors found. Create events and scrape sponsors to
                      see them here.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                filteredSponsors.map((sponsor) => {
                  const event = events.find(
                    (e) => String(e.id) === String(sponsor.event_id),
                  );
                  return (
                    <Card key={sponsor.id} className={cn("border")}>
                      <CardContent className="pt-4 pb-4">
                        <div className="space-y-4">
                          <div className="flex items-start gap-2">
                            <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-lg font-bold text-muted-foreground flex-shrink-0">
                              {sponsor.name.charAt(0).toUpperCase()}
                            </div>
                            <div className="flex-1 min-w-0">
                              <h3 className="text-m font-semibold text-foreground">
                                {sponsor.name}
                              </h3>
                              <div className="flex flex-wrap gap-3 text-sm mt-2">
                                {/* {sponsor.website_url && ( */}
                                <a
                                  href={sponsor?.website_url || "#"}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center font-medium gap-1 text-primary hover:underline transition-colors cursor-pointer"
                                >
                                  <Globe className="h-3.5 w-3.5" />
                                  Website
                                  <SquareArrowOutUpRight className="h-3.5 w-3.5" />
                                </a>
                                {/* )} */}

                                {/* {sponsor.linkdinUrl && ( */}
                                <a
                                  href={sponsor?.linkdinUrl || "#"}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center font-medium gap-1 text-primary hover:underline transition-colors cursor-pointer"
                                >
                                  LinkedIn
                                  <SquareArrowOutUpRight className="h-3.5 w-3.5" />
                                </a>
                                {/* )} */}

                                {sponsor.contactEmail && (
                                  <a
                                    href={`mailto:${sponsor.contactEmail}`}
                                    className="inline-flex items-center font-medium gap-1 text-primary hover:underline transition-colors cursor-pointer"
                                  >
                                    <Mail className="h-3.5 w-3.5" />
                                    {sponsor.contactEmail}
                                  </a>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-2 items-end">
                              <Button
                                variant="secondary"
                                size="sm"
                                className={cn(
                                  "text-xs border",
                                  sponsor.auto_refresh === false &&
                                    "bg-red-50 text-red-700 border-red-200 hover:bg-red-100",
                                )}
                                disabled={togglingId === sponsor.id}
                                onClick={() =>
                                  handleToggleAutoRefresh(
                                    sponsor.id,
                                    sponsor.auto_refresh ?? true,
                                  )
                                }
                              >
                                {sponsor.auto_refresh === false ? (
                                  <>
                                    <ShieldOff className="h-3.5 w-3.5" />
                                    Auto-refresh Off
                                  </>
                                ) : (
                                  <>
                                    <ShieldCheck className="h-3.5 w-3.5" />
                                    Auto-refresh On
                                  </>
                                )}
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                className="text-xs border px-2 py-1"
                                onClick={() => openMergeModal(sponsor)}
                              >
                                <GitMerge /> Merge Duplicate
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                className="text-xs border px-2 py-1"
                              >
                                <Sparkles /> AI Populate
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                className="text-xs border px-2 py-1"
                                onClick={() => openEditModal(sponsor)}
                              >
                                <Pencil /> Edit Profile
                              </Button>
                            </div>
                          </div>
                          <div className="text-muted-foreground">
                            <p>{sponsor?.description || "This is example."}</p>
                          </div>
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <Newspaper className="h-4 w-4" />
                            <span>Event Participation (1)</span>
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

      {/* Merge Duplicate Sponsor Modal */}
      <Dialog
        open={mergingSponsor !== null}
        onOpenChange={(open) => {
          if (!open) closeMergeModal();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Merge Duplicate Sponsor</DialogTitle>
            <DialogDescription>
              Merge{" "}
              <span className="font-semibold text-foreground">
                &quot;{mergingSponsor?.name}&quot;
              </span>{" "}
              into another sponsor. All event participations will be
              consolidated under the target sponsor.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-2">
            <Label htmlFor="merge-target">Merge into</Label>
            <Select value={mergeTargetId} onValueChange={setMergeTargetId}>
              <SelectTrigger id="merge-target">
                <SelectValue placeholder="Select target sponsor..." />
              </SelectTrigger>
              <SelectContent onScroll={handleMergeDropdownScroll}>
                <div className="px-3 pb-2">
                  <Input
                    value={mergeDropdownQuery}
                    onChange={(e) => setMergeDropdownQuery(e.target.value)}
                    placeholder="Search sponsors..."
                    className="w-full"
                  />
                </div>

                {mergeDropdownLoading ? (
                  <div className="px-3 py-2 text-sm text-muted-foreground">
                    Loading sponsors...
                  </div>
                ) : mergeDropdownVisibleSponsors.length === 0 ? (
                  <div className="px-3 py-2 text-sm text-muted-foreground">
                    No sponsors match your search.
                  </div>
                ) : (
                  mergeDropdownVisibleSponsors.map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>
                      {s.name}
                    </SelectItem>
                  ))
                )}

                {mergeDropdownLoadingMore && (
                  <div className="px-3 py-2 text-sm text-muted-foreground">
                    Loading more sponsors...
                  </div>
                )}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={closeMergeModal}
              disabled={mergeLoading}
            >
              Cancel
            </Button>
            <Button
              onClick={handleMerge}
              disabled={!mergeTargetId || mergeLoading}
            >
              {mergeLoading && (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              )}
              Merge
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Profile Modal */}
      <Dialog
        open={editingSponsor !== null}
        onOpenChange={(open) => {
          if (!open) closeEditModal();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Profile — {editingSponsor?.name}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="edit-linkedin">LinkedIn URL</Label>
              <Input
                id="edit-linkedin"
                value={editForm.linkdinUrl}
                onChange={(e) =>
                  setEditForm({ ...editForm, linkdinUrl: e.target.value })
                }
                placeholder="https://linkedin.com/company/..."
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-email">Contact Email</Label>
              <Input
                id="edit-email"
                type="email"
                value={editForm.contactEmail}
                onChange={(e) =>
                  setEditForm({ ...editForm, contactEmail: e.target.value })
                }
                placeholder="info@example.com"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-photo">Profile Photo URL</Label>
              <Input
                id="edit-photo"
                value={editForm.logo_url}
                onChange={(e) =>
                  setEditForm({ ...editForm, logo_url: e.target.value })
                }
                placeholder="https://example.com/photo.jpg"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-description">Description / Write-up</Label>
              <Textarea
                id="edit-description"
                value={editForm.description}
                onChange={(e) =>
                  setEditForm({ ...editForm, description: e.target.value })
                }
                rows={4}
                placeholder="Brief description about the sponsor..."
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={closeEditModal}
              disabled={editLoading}
            >
              Cancel
            </Button>
            <Button onClick={handleEditSave} disabled={editLoading}>
              {editLoading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Save Profile
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
