"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { toast } from "sonner";
import { EventPagination } from "@/components/events/EventPagination";
import { SponsorsPageHeader } from "./SponsorsPageHeader";
import { SponsorsFilters } from "./SponsorsFilters";
import { sponsorsApiUrl } from "@/lib/sponsorsApi";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const DEFAULT_PAGE_SIZE = PAGE_SIZE_OPTIONS[0];
const MERGE_DROPDOWN_LIMIT = 20;

interface SponsorEvent {
  event_id: string | number | null;
  event_name: string | null;
  event_location?: string | null;
  event_start_date?: string | null;
  event_end_date?: string | null;
  event_status?: string | null;
  via_alias_name?: string | null;
}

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
  merged_count?: number;
  events?: SponsorEvent[];
  contact_number: any;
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
  const queryClient = useQueryClient();

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);

  // View & filters
  const [view, setView] = useState<"grouped" | "table">("grouped");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [filterTier, setFilterTier] = useState("all");
  const [filterChanged, setFilterChanged] = useState("all");

  // Sponsor multi-select dropdown (paginated, infinite-scroll)
  const [selectedSponsors, setSelectedSponsors] = useState<string[]>([]);
  const [sponsorOptions, setSponsorOptions] = useState<string[]>([]);
  const [sponsorsOptionsPage, setSponsorsOptionsPage] = useState(1);
  const [sponsorsOptionsHasMore, setSponsorsOptionsHasMore] = useState(true);
  const [sponsorsOptionsLoadingMore, setSponsorsOptionsLoadingMore] =
    useState(false);
  const [sponsorDropdownSearch, setSponsorDropdownSearch] = useState("");
  const [debouncedSponsorDropdownSearch, setDebouncedSponsorDropdownSearch] =
    useState("");

  // Debounce the page-level search input so we don't fire the API on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Immediately reset pagination when the user types a new search query.
  useEffect(() => {
    if (searchQuery !== "") {
      setPage(1);
    }
  }, [searchQuery]);

  // Debounce the in-dropdown search input.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSponsorDropdownSearch(sponsorDropdownSearch.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [sponsorDropdownSearch]);

  // Reset back to page 1 whenever the active filter set changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage(1);
  }, [
    filterTier,
    filterChanged,
    debouncedSearchQuery,
    selectedSponsors,
    pageSize,
  ]);

  const sponsorsQueryString = useMemo(() => {
    const params = new URLSearchParams();
    params.append("limit", String(pageSize));
    params.append("page", String(page));
    if (filterTier !== "all") params.append("tier", filterTier);
    if (filterChanged === "changed") params.append("changed", "true");
    else if (filterChanged === "unchanged") params.append("changed", "false");
    if (debouncedSearchQuery) params.append("name", debouncedSearchQuery);
    if (selectedSponsors.length > 0)
      params.append("names", selectedSponsors.join(","));
    return params.toString();
  }, [
    page,
    pageSize,
    filterTier,
    filterChanged,
    debouncedSearchQuery,
    selectedSponsors,
  ]);

  const sponsorsQueryKey = useMemo(
    () => ["sponsors", sponsorsQueryString],
    [sponsorsQueryString],
  );

  const { data: sponsorsData, isLoading: loading } = useQuery({
    queryKey: sponsorsQueryKey,
    queryFn: async () => {
      const res = await fetchWithAuth(sponsorsApiUrl("admin", sponsorsQueryString));
      if (!res.ok) {
        return { data: [], pagination: { page: 1, total: 0, limit: pageSize } };
      }
      return res.json();
    },
    placeholderData: (prev) => prev,
  });

  const sponsors: Sponsor[] = sponsorsData?.data || [];
  const paginationTotal = sponsorsData?.pagination?.total ?? 0;
  const paginationLimit = sponsorsData?.pagination?.limit ?? pageSize;
  const pagination: PaginationData = {
    page: sponsorsData?.pagination?.page ?? page,
    total: paginationTotal,
    totalPages:
      paginationTotal > 0 ? Math.ceil(paginationTotal / paginationLimit) : 0,
  };

  const invalidateSponsors = () =>
    queryClient.invalidateQueries({ queryKey: ["sponsors"] });

  // Paginated loader for the multi-select dropdown options.
  // `reset` = true clears existing options and starts from page 1 (used when
  // the dropdown's search input changes).
  const loadMoreSponsorOptions = useCallback(
    async (reset = false) => {
      if (!reset && (sponsorsOptionsLoadingMore || !sponsorsOptionsHasMore))
        return;
      setSponsorsOptionsLoadingMore(true);
      try {
        const pageToFetch = reset ? 1 : sponsorsOptionsPage;
        const query = new URLSearchParams();
        query.set("page", String(pageToFetch));
        query.set("limit", "50");
        if (debouncedSponsorDropdownSearch) {
          query.set("name", debouncedSponsorDropdownSearch);
        }
        const res = await fetchWithAuth(sponsorsApiUrl("admin", query));
        if (!res.ok) return;
        const data = await res.json();
        const rows: Sponsor[] = data.data || [];
        const nextNames = rows
          .map((r) => String(r.name || "").trim())
          .filter(Boolean);

        setSponsorOptions((prev) => {
          const base = reset ? [] : prev;
          const set = new Set(base);
          nextNames.forEach((n) => set.add(n));
          return Array.from(set).sort((a, b) => a.localeCompare(b));
        });

        const totalPages: number = data.pagination?.totalPages ?? 0;
        const nextPage = pageToFetch + 1;
        setSponsorsOptionsPage(nextPage);
        setSponsorsOptionsHasMore(
          totalPages > 0 ? nextPage <= totalPages : rows.length > 0,
        );
      } catch (error) {
        console.error("Failed to load sponsor options:", error);
      } finally {
        setSponsorsOptionsLoadingMore(false);
      }
    },
    [
      sponsorsOptionsHasMore,
      sponsorsOptionsLoadingMore,
      sponsorsOptionsPage,
      debouncedSponsorDropdownSearch,
    ],
  );

  // Reset and re-fetch dropdown options whenever the in-dropdown search changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSponsorsOptionsPage(1);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSponsorsOptionsHasMore(true);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadMoreSponsorOptions(true);
    // We intentionally depend only on the debounced query — loadMoreSponsorOptions
    // is recreated on every state tick and would loop if included.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSponsorDropdownSearch]);

  // Lazy-load the dropdown options on first open instead of on mount.
  const handleSponsorDropdownOpen = useCallback(() => {
    if (sponsorOptions.length === 0) loadMoreSponsorOptions();
  }, [sponsorOptions.length, loadMoreSponsorOptions]);

  // Client-side filter: search + selected sponsor names
  const filteredSponsors = useMemo(() => {
    let result = sponsors;
    if (selectedSponsors.length > 0) {
      const set = new Set(selectedSponsors.map((n) => n.toLowerCase()));
      result = result.filter((sp) => set.has(sp.name.toLowerCase()));
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter((sp) => sp.name.toLowerCase().includes(q));
    }
    return result;
  }, [sponsors, searchQuery, selectedSponsors]);

  // Unique tiers for dropdown
  const uniqueTiers = useMemo(() => {
    const tiers = new Set(sponsors.map((s) => s.tier).filter(Boolean));
    return Array.from(tiers) as string[];
  }, [sponsors]);

  const handlePageChange = (newPage: number) => {
    setPage(newPage);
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
    website_url: "",
    linkdinUrl: "",
    contactEmail: "",
    logo_url: "",
    description: "",
    contact_number: "",
  });
  const [editLoading, setEditLoading] = useState(false);

  // AI Populate state
  const [populatingId, setPopulatingId] = useState<number | null>(null);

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

        const res = await fetchWithAuth(sponsorsApiUrl("admin", params));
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

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMergeDropdownQuery("");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMergeDropdownSponsors([]);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMergeDropdownPage(1);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMergeDropdownTotalPages(1);
    // eslint-disable-next-line react-hooks/set-state-in-effect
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
    console.log("=============>handleMerger");
    if (!mergingSponsor || !mergeTargetId) return;

    const targetSponsor = mergeDropdownSponsors.find(
      (s) => String(s.id) === mergeTargetId,
    );
    if (!targetSponsor) {
      toast.error("Selected sponsor not found. Please reopen the dialog.");
      return;
    }

    setMergeLoading(true);
    try {
      const res = await fetchWithAuth("/api/sponsors/merge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source_id: mergingSponsor.id,
          target_id: targetSponsor.id,
        }),
      });

      const payload = await res.json().catch(() => ({}));

      if (res.ok) {
        toast.success(
          payload?.message ||
            `Merged "${mergingSponsor.name}" into "${targetSponsor.name}"`,
        );
        closeMergeModal();
        invalidateSponsors();
        return;
      }

      const errorMessage =
        payload?.error ||
        (res.status === 404
          ? "One of the sponsors could not be found"
          : res.status === 409
            ? "These sponsors are already merged or invalid"
            : "Failed to merge sponsors");

      toast.error(errorMessage);
      console.error("Merge failed:", res.status, payload);
    } catch (error) {
      toast.error("Failed to merge sponsors. Please try again.");
      console.error("Merge failed:", error);
    } finally {
      setMergeLoading(false);
    }
  };

  const openEditModal = (sponsor: Sponsor) => {
    setEditingSponsor(sponsor);
    setEditForm({
      website_url: sponsor.website_url || "",
      linkdinUrl: sponsor.linkdinUrl || "",
      contactEmail: sponsor.contactEmail || "",
      logo_url: sponsor.logo_url || "",
      description: sponsor.description || "",
      contact_number: sponsor.contact_number || "",
    });
  };

  const closeEditModal = () => {
    setEditingSponsor(null);
    setEditForm({
      website_url: "",
      linkdinUrl: "",
      contactEmail: "",
      logo_url: "",
      description: "",
      contact_number: "",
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
          website_url: editForm.website_url,
          changed: editingSponsor.changed,
          linkdinUrl: editForm.linkdinUrl,
          contactEmail: editForm.contactEmail,
          contactNumber: editForm.contact_number,
          logo_url: editForm.logo_url,
          description: editForm.description,
        }),
      });

      if (res.ok) {
        closeEditModal();
        invalidateSponsors();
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

  const handleAIPopulate = async (sponsorId: number) => {
    setPopulatingId(sponsorId);
    try {
      const res = await fetchWithAuth(
        `/api/scrapProfile?sponsor_id=${sponsorId}`,
        {
          method: "POST",
        },
      );

      if (res.ok) {
        const data = await res.json();
        toast.success(
          `AI populated profile for sponsor. Processed: ${data.processed}, Updated: ${data.updated}`,
        );
        invalidateSponsors();
      } else {
        const error = await res.json();
        toast.error(error.error || "Failed to populate sponsor profile");
      }
    } catch (error) {
      toast.error("Failed to populate sponsor profile. Please try again.");
      console.error("AI Populate failed:", error);
    } finally {
      setPopulatingId(null);
    }
  };

  const patchAutoRefreshInCache = (sponsorId: number, value: boolean) => {
    queryClient.setQueryData(sponsorsQueryKey, (old: any) => {
      if (!old?.data) return old;
      return {
        ...old,
        data: old.data.map((sp: Sponsor) =>
          sp.id === sponsorId ? { ...sp, auto_refresh: value } : sp,
        ),
      };
    });
  };

  return (
    <div className="flex flex-col h-[calc(100dvh-64px)] overflow-y-auto">
      {/* Fixed header */}
      <div className="flex-none px-6 pt-6 pb-4 bg-background">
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
          sponsorOptions={sponsorOptions}
          selectedSponsors={selectedSponsors}
          onSelectedSponsorsChange={setSelectedSponsors}
          onLoadMoreSponsors={() => loadMoreSponsorOptions(false)}
          sponsorsHasMore={sponsorsOptionsHasMore}
          sponsorsLoadingMore={sponsorsOptionsLoadingMore}
          onSponsorDropdownOpen={handleSponsorDropdownOpen}
          sponsorDropdownSearch={sponsorDropdownSearch}
          onSponsorDropdownSearchChange={setSponsorDropdownSearch}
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
        <div className="h-full overflow-y-auto snap-y snap-mandatory scroll-smooth">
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
                  const eventList: SponsorEvent[] =
                    sponsor.events && sponsor.events.length > 0
                      ? sponsor.events
                      : [
                          {
                            event_id: sponsor.event_id,
                            event_name: `Event #${sponsor.event_id}`,
                            via_alias_name: null,
                          },
                        ];
                  const mergedCount = sponsor.merged_count ?? 0;
                  return (
                    <Card
                      key={sponsor.id}
                      className={cn("border snap-start scroll-mt-2")}
                    >
                      <CardContent className="pt-4 pb-4">
                        <div className="space-y-4">
                          <div className="flex items-start gap-2">
                            <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-lg font-bold text-muted-foreground flex-shrink-0">
                              {sponsor.name.charAt(0).toUpperCase()}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-m font-semibold text-foreground">
                                  {sponsor.name}
                                </h3>
                                {mergedCount > 0 && (
                                  <Badge
                                    variant="outline"
                                    className="text-xs gap-1 bg-muted/40 text-muted-foreground"
                                  >
                                    <GitMerge className="h-3 w-3" />
                                    {mergedCount} merged
                                  </Badge>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-3 text-sm mt-2">
                                {/* {sponsor.website_url && ( */}
                                {/* WEBSITE */}
                                {/* WEBSITE */}
                                <TooltipProvider>
                                  {/* WEBSITE */}
                                  {sponsor?.website_url ? (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <a
                                          href={sponsor.website_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center font-medium gap-1 text-primary hover:underline transition-colors cursor-pointer"
                                        >
                                          <Globe className="h-3.5 w-3.5" />

                                          {sponsor.website_url.replace(
                                            /^https?:\/\//,
                                            "",
                                          )}

                                          <SquareArrowOutUpRight className="h-3.5 w-3.5" />
                                        </a>
                                      </TooltipTrigger>

                                      <TooltipContent>
                                        <p className="max-w-[250px] break-all">
                                          {sponsor.website_url}
                                        </p>
                                      </TooltipContent>
                                    </Tooltip>
                                  ) : (
                                    <div className="inline-flex items-center font-medium gap-1 text-primary">
                                      <Globe className="h-3.5 w-3.5" />
                                      Website
                                      <SquareArrowOutUpRight className="h-3.5 w-3.5" />
                                    </div>
                                  )}

                                  {/* LINKEDIN */}
                                  {sponsor?.linkdinUrl ? (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <a
                                          href={sponsor.linkdinUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center font-medium gap-1 text-primary hover:underline transition-colors cursor-pointer"
                                        >
                                          {/* {sponsor.linkdinUrl ? sponsor.linkdinUrl :"LinkedIn"} */}
                                          LinkedIn
                                          <SquareArrowOutUpRight className="h-3.5 w-3.5" />
                                        </a>
                                      </TooltipTrigger>

                                      <TooltipContent>
                                        <p className="max-w-[400px] break-all">
                                          {sponsor.linkdinUrl}
                                        </p>
                                      </TooltipContent>
                                    </Tooltip>
                                  ) : (
                                    <div className="inline-flex items-center font-medium gap-1 text-primary">
                                      LinkedIn
                                      <SquareArrowOutUpRight className="h-3.5 w-3.5" />
                                    </div>
                                  )}
                                </TooltipProvider>
                              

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
                              {/* <Button
                                variant="secondary"
                                size="sm"
                                className="text-xs border"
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
                                    <ShieldOff className="h-3.5 w-3.5 text-red-600" />
                                    Auto-refresh Off
                                  </>
                                ) : (
                                  <>
                                    <ShieldCheck className="h-3.5 w-3.5 text-green-600" />
                                    Auto-refresh On
                                  </>
                                )}
                              </Button> */}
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
                                onClick={() => handleAIPopulate(sponsor.id)}
                                disabled={populatingId === sponsor.id}
                              >
                                {populatingId === sponsor.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="h-3.5 w-3.5" />
                                )}
                                AI Populate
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
                          <div
                            className={cn(
                              "text-muted-foreground",
                              sponsor?.description &&
                                "max-h-[150px] overflow-y-auto border rounded p-3 bg-muted/30",
                            )}
                          >
                            <p>{sponsor?.description || "Description"}</p>
                          </div>
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <Newspaper className="h-4 w-4" />
                            <span>
                              Event Participation ({eventList.length})
                            </span>
                          </div>
                          <div className="space-y-1">
                            {eventList.map((evt, idx) => (
                              <div
                                key={`${sponsor.id}-${evt.event_id ?? idx}-${idx}`}
                                className="border rounded-sm p-1 bg-muted"
                              >
                                <div className="flex items-center justify-between gap-4">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <Calendar className="h-4 w-4 text-muted-foreground" />
                                    <span className="font-medium text-sm text-foreground">
                                      {evt.event_name ||
                                        `Event #${evt.event_id}`}
                                    </span>
                                    {evt.via_alias_name && (
                                      <Badge
                                        variant="outline"
                                        className="text-xs gap-1 bg-background text-muted-foreground"
                                      >
                                        via &quot;{evt.via_alias_name}&quot;
                                      </Badge>
                                    )}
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
                                        Updated{" "}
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
                            ))}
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
                onPageChange={handlePageChange}
              />
            </div>
          </div>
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
              <Label htmlFor="edit-website">Website URL</Label>
              <Input
                id="edit-website"
                value={editForm.website_url}
                onChange={(e) =>
                  setEditForm({ ...editForm, website_url: e.target.value })
                }
                placeholder="https://example.com"
              />
            </div>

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
              <Label htmlFor="edit-contact-number">Contact Number</Label>

              <Input
                id="edit-contact-number"
                value={editForm.contact_number}
                onChange={(e) => {
                  // Allow only numbers, + and spaces
                  const value = e.target.value.replace(/[^\d+ ]/g, "");

                  setEditForm({
                    ...editForm,
                    contact_number: value,
                  });
                }}
                placeholder="+44 7123 456789"
                maxLength={15}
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
