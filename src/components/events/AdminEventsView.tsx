"use client";

import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger, 
} from "@/components/ui/alert-dialog";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Eye,
  Pencil,
  Trash2,
  RefreshCw,
  Loader2,
  DollarSign,
  Gift,
  TrendingUp,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { cn, fetchWithAuth } from "@/lib/utils";
import { EventPagination } from "./EventPagination";
import { EventsHeader } from "./EventsHeader";
import { EventsFilters } from "./EventsFilters";
import { EventFormDialog } from "./EventFormDialog";
import { EventSponsorsSheet } from "./EventSponsorsSheet";
import { eventsApiUrl } from "@/lib/eventsApi";
import { sponsorsApiUrl } from "@/lib/sponsorsApi";

interface AdminEvent {
  id: string | number;
  name: string;
  description: string;
  start_date?: string;
  end_date?: string;
  startDate?: string;
  endDate?: string;
  location: string;
  sponsors_portal_link?: string;
  sponsorsPortalLink?: string;
  status: "Active" | "Upcoming" | "Completed";
  created_at?: string;
  createdAt?: string;
  isFree?: boolean;
  sponsors?: Array<{ id: number | string }>;
  series_id?: number | null;
  series?: { id: number; name: string } | null;
}


interface AdminSponsor {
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

interface ScrapeLog {
  id: number;
  event_id: number;
  scraped_at: string;
  changes_detected: boolean;
  summary: string;
  sponsors_found: number;
}

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const DEFAULT_PAGE_SIZE = PAGE_SIZE_OPTIONS[0];

const statusColors: Record<string, string> = {
  Active: "bg-green-100 text-green-800 border-green-200",
  Upcoming: "bg-blue-100 text-blue-800 border-blue-200",
  Completed: "bg-gray-100 text-gray-800 border-gray-200",
  Paid: "bg-yellow-100 text-[rgb(146_64_14)] border-yellow-200",
  Free: "bg-green-100 text-green-800 border-green-200",
};

const createEvent = async (eventData: any) => {
  const response = await fetchWithAuth("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(eventData),
  });
  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to create event");
  }
  const result = await response.json();

  // Event created successfully: scrape its sponsors (same call as the Scrape
  // button), only when it has a sponsors link. Not awaited, because a scrape
  // takes minutes; the running scrape is returned as `scrape` so the page can
  // show "Scraping…" and the result.
  const newId = result?.valueData?.id;
  const sponsorsLink =
    typeof eventData?.sponsors_portal_link === "string" ? eventData.sponsors_portal_link.trim() : "";
  if (result?.insertResult === true && newId && sponsorsLink) {
    result.scrape = scrapeEvent(newId);
  }
  return result;
};

const updateEvent = async (eventData: any) => {
  const response = await fetchWithAuth("/api/events", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(eventData),
  });
  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to update event");
  }
  return response.json();
};

const deleteEvent = async (id: string | number) => {
  const response = await fetchWithAuth(`/api/events?id=${id}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to delete event");
  }
  return response.json();
};

const SHEET_SPONSORS_PAGE_SIZE = 20;

const fetchSponsorsForEvent = async (
  eventId: string | number,
  page = 1,
  limit: number = SHEET_SPONSORS_PAGE_SIZE,
): Promise<{ data: AdminSponsor[]; total: number }> => {
  const response = await fetchWithAuth(
    sponsorsApiUrl("admin", `event_id=${eventId}&page=${page}&limit=${limit}`),
  );
  if (!response.ok) return { data: [], total: 0 };
  const json = await response.json();
  return {
    data: json.data || [],
    total: json.pagination?.total ?? (json.data?.length || 0),
  };
};

const fetchScrapeLogsForEvent = async (
  eventId: string | number,
): Promise<ScrapeLog[]> => {
  const response = await fetchWithAuth(
    `/api/scrape-logs?event_id=${eventId}&limit=10`,
  );
  if (!response.ok) return [];
  const data = await response.json();
  return data.data || [];
};

const scrapeEvent = async (eventId: string | number) => {
  const response = await fetchWithAuth("/api/scrape", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event_id: eventId }),
  });
  if (!response.ok) {
    const errorData = await response.json();
    throw new Error(errorData.error || "Failed to scrape sponsors");
  }
  return response.json();
};

function getEventField(evt: AdminEvent, field: string): string {
  switch (field) {
    case "startDate":
      return evt.start_date || evt.startDate || "";
    case "endDate":
      return evt.end_date || evt.endDate || "";
    case "sponsorsPortalLink":
      return evt.sponsors_portal_link || evt.sponsorsPortalLink || "";
    default:
      return (evt as any)[field] || "";
  }
}

export function AdminEventsView() {
  const queryClient = useQueryClient();

  // New events whose sponsor scrape (started right after create) is running
  const [autoScrapingIds, setAutoScrapingIds] = useState<Set<string>>(new Set());

  /** Re-fetch one event and replace it in the cached table pages. */
  const refreshEventRow = async (eventId: string | number) => {
    const res = await fetchWithAuth(
      eventsApiUrl("admin", `eventIds=${eventId}&includePast=true&page=1&limit=1`),
    );
    if (!res.ok) return;
    const fresh: AdminEvent | undefined = (await res.json())?.data?.[0];
    if (!fresh) return;
    queryClient.setQueriesData<any>({ queryKey: ["admin-events"] }, (old: any) =>
      Array.isArray(old?.data)
        ? {
            ...old,
            data: old.data.map((e: AdminEvent) =>
              String(e.id) === String(fresh.id) ? { ...e, ...fresh } : e,
            ),
          }
        : old,
    );
  };

  /**
   * Follow the sponsor scrape that createEvent started for a new event: the
   * row shows "Scraping…" until it finishes, then a message shows the result.
   * Not awaited by the form, so the dialog closes right away.
   */
  const scrapeNewEvent = async (
    eventId: string | number,
    eventName: string,
    scrape: Promise<{ changes?: { added?: number; modified?: number; removed?: number } }>,
  ) => {
    const key = String(eventId);
    const setScraping = (on: boolean) =>
      setAutoScrapingIds((prev) => {
        const next = new Set(prev);
        if (on) next.add(key);
        else next.delete(key);
        return next;
      });

    setScraping(true);
    toast.info(`Scraping sponsors for "${eventName}". This can take a few minutes.`);
    try {
      const result = await scrape;
      const changes = result?.changes || {};
      toast.success(
        `Sponsors scraped for "${eventName}": ${changes.added ?? 0} added, ${changes.modified ?? 0} updated, ${changes.removed ?? 0} removed`,
      );
    } catch (error) {
      toast.error(
        `Sponsor scrape for "${eventName}" failed: ${(error as Error)?.message || "unknown error"}. Use the Scrape button to try again.`,
      );
    } finally {
      await refreshEventRow(eventId).catch(() => {});
      setScraping(false);
    }
  };

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AdminEvent | null>(null);
  const [sheetEvent, setSheetEvent] = useState<AdminEvent | null>(null);
  const [sheetSponsors, setSheetSponsors] = useState<AdminSponsor[]>([]);
  const [sheetSponsorsPage, setSheetSponsorsPage] = useState(1);
  const [sheetSponsorsHasMore, setSheetSponsorsHasMore] = useState(false);
  const [sheetSponsorsLoadingMore, setSheetSponsorsLoadingMore] = useState(false);
  const [sheetLogs, setSheetLogs] = useState<ScrapeLog[]>([]);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [scrapingEventId, setScrapingEventId] = useState<
    string | number | null
  >(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");

  // Debounce search input — keeps typing snappy without firing the API
  // on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  // Reset to page 1 whenever the filter set changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage(1);
  }, [debouncedSearch, filterStatus, pageSize]);

  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["admin-events", page, pageSize, debouncedSearch, filterStatus],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
      });
      if (debouncedSearch) params.set("search", debouncedSearch);
      // "All" = every event (Upcoming, Active and Completed), newest first;
      // otherwise only the chosen status
      if (filterStatus !== "all") params.set("status", filterStatus);
      else params.set("includePast", "true");
      const res = await fetchWithAuth(eventsApiUrl("admin", params));
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to fetch events");
      }
      return res.json();
    },
    placeholderData: (prev) => prev,
  });

  const events: AdminEvent[] = data?.data || [];
  const pagination = {
    page,
    limit: pageSize,
    total: data?.pagination?.total || 0,
  };
  // isLoading is only true on the first fetch (placeholderData keeps prior
  // results on refetch). isFetching covers search/filter/pagination refetches,
  // so the skeleton shows for those too — same as the first render.
  const loading = isLoading || isFetching;

  const invalidateEvents = () =>
    queryClient.invalidateQueries({ queryKey: ["admin-events"] });

  const handlePageSizeChange = (size: number) => {
    setPageSize(size);
  };

  const openSheet = async (evt: AdminEvent) => {
    setSheetEvent(evt);
    setSheetLoading(true);
    setSheetLogs([]);
    setSheetSponsors([]);
    setSheetSponsorsPage(1);
    setSheetSponsorsHasMore(false);
    try {
      const [sponsorsRes, logs] = await Promise.all([
        fetchSponsorsForEvent(evt.id, 1, SHEET_SPONSORS_PAGE_SIZE),
        fetchScrapeLogsForEvent(evt.id),
      ]);
      setSheetSponsors(sponsorsRes.data);
      setSheetSponsorsHasMore(sponsorsRes.data.length < sponsorsRes.total);
      setSheetLogs(logs);
    } catch {
      setSheetSponsors([]);
      setSheetSponsorsHasMore(false);
      setSheetLogs([]);
    } finally {
      setSheetLoading(false);
    }
  };

  const loadMoreSheetSponsors = async () => {
    if (
      !sheetEvent ||
      sheetSponsorsLoadingMore ||
      sheetLoading ||
      !sheetSponsorsHasMore
    ) {
      return;
    }
    setSheetSponsorsLoadingMore(true);
    try {
      const nextPage = sheetSponsorsPage + 1;
      const { data: more, total } = await fetchSponsorsForEvent(
        sheetEvent.id,
        nextPage,
        SHEET_SPONSORS_PAGE_SIZE,
      );
      setSheetSponsors((prev) => {
        const combined = [...prev, ...more];
        setSheetSponsorsHasMore(combined.length < total);
        return combined;
      });
      setSheetSponsorsPage(nextPage);
    } catch {
      // Allow the user to scroll again to retry; do not flip hasMore off.
    } finally {
      setSheetSponsorsLoadingMore(false);
    }
  };

  const handleScrape = async (evt: AdminEvent) => {
    setScrapingEventId(evt.id);
    try {
      const result = await scrapeEvent(evt.id);
      const { changes } = result;
      const totalChanges = changes.added + changes.modified + changes.removed;
      if (totalChanges > 0) {
        toast.success(
          `Scrape complete: ${changes.added} added, ${changes.modified} updated, ${changes.removed} removed`,
        );
      } else {
        toast.success("Scrape complete: no changes detected");
      }
      const [sponsorsRes, logs] = await Promise.all([
        fetchSponsorsForEvent(evt.id, 1, SHEET_SPONSORS_PAGE_SIZE),
        fetchScrapeLogsForEvent(evt.id),
      ]);
      if (sheetEvent && String(sheetEvent.id) === String(evt.id)) {
        setSheetSponsors(sponsorsRes.data);
        setSheetSponsorsPage(1);
        setSheetSponsorsHasMore(
          sponsorsRes.data.length < sponsorsRes.total,
        );
        setSheetLogs(logs);
      }
      await invalidateEvents();
    } catch (error: any) {
      toast.error(error.message || "Scrape failed");
    } finally {
      setScrapingEventId(null);
    }
  };

  const handleFormSave = async (formData: any) => {
    try {
      if (editingEvent) {
        await updateEvent({
          id: editingEvent.id,
          name: formData.name,
          description: formData.description,
          start_date: formData.startDate,
          end_date: formData.endDate,
          location: formData.location,
          sponsors_portal_link: formData.sponsorsPortalLink,
          status: formData.status,
          isFree: formData.isFree,
        });
        toast.success("Event updated successfully");
      } else {
        const result = await createEvent({
          name: formData.name,
          description: formData.description,
          start_date: formData.startDate,
          end_date: formData.endDate,
          location: formData.location,
          sponsors_portal_link: formData.sponsorsPortalLink,
          status: formData.status,
          isFree: formData.isFree,
        });

        // The API returns { insertResult: boolean, ... }. When the
        // underlying KDL insert silently fails it returns false even
        // though HTTP is 200 — treat that as an error so the modal
        // stays open and the user knows nothing was persisted.
        if (result?.insertResult !== true) {
          toast.error("Failed to create event. Please try again.");
          throw new Error("Event create failed: insertResult was not true");
        }

        toast.success("Event created successfully");

        // createEvent started the sponsor scrape (event has a sponsors link)
        if (result?.scrape) {
          void scrapeNewEvent(result.valueData.id, formData.name, result.scrape);
        }
      }
      await invalidateEvents();
    } catch (error: any) {
      throw error;
    }
  };

  const handleDelete = async (id: string | number) => {
    try {
      await deleteEvent(id);
      toast.success("Event deleted");
      await invalidateEvents();
    } catch (error: any) {
      toast.error(error.message || "Failed to delete event");
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await invalidateEvents();
      toast.success("Events refreshed");
    } catch {
      toast.error("Failed to refresh events");
    } finally {
      setRefreshing(false);
    }
  };

  const filteredEvents = events;

  const totalPages = Math.ceil(pagination.total / pageSize);

  return (
    // <div className="flex flex-col h-[calc(100vh-64px)] bg-background p-6 gap-6 overflow-hidden">
    <div className="flex h-[calc(100dvh-64px)] flex-col gap-6 overflow-y-auto p-6">
      {/* Header Section */}
      <div className="flex-none flex items-start justify-between">
        <EventsHeader
          onRefresh={handleRefresh}
          refreshing={refreshing}
          onAddEvent={() => {
            setEditingEvent(null);
            setDialogOpen(true);
          }}
        />
      </div>

      {/* Filters Card */}
      <div className="flex-none rounded-xl border bg-card p-6 shadow-sm">
        <EventsFilters
          filterStatus={filterStatus}
          onStatusChange={setFilterStatus}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
        />
      </div>

      {/* Table Section */}
      <div className="flex-1 min-h-0 overflow-hidden rounded-xl border bg-card shadow-sm flex flex-col">
        {/* Scrollable Table */}
        <div className="flex-1 min-h-0 overflow-y-auto">
          <Table containerClassName="overflow-visible">
            {/* Sticky Header */}
            <TableHeader className="sticky top-0 z-20 bg-background border-b">
              <TableRow>
                <TableHead className="font-bold">Name</TableHead>
                <TableHead className="font-bold">Dates</TableHead>
                <TableHead className="font-bold">Location</TableHead>
                <TableHead className="font-bold">Status</TableHead>
                <TableHead className="font-bold">Type</TableHead>
                <TableHead className="font-bold">Sponsors</TableHead>
                <TableHead className="text-center">Actions</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody>
              {loading ? (
                Array.from({ length: Math.min(pageSize, 10) }).map((_, i) => (
                  <TableRow key={`skeleton-${i}`}>
                    <TableCell>
                      <Skeleton className="h-4 w-32" />
                    </TableCell>

                    <TableCell>
                      <Skeleton className="h-4 w-40" />
                    </TableCell>

                    <TableCell>
                      <Skeleton className="h-4 w-24" />
                    </TableCell>

                    <TableCell>
                      <Skeleton className="h-6 w-16" />
                    </TableCell>

                    <TableCell>
                      <Skeleton className="h-6 w-16" />
                    </TableCell>

                    <TableCell>
                      <Skeleton className="h-4 w-20" />
                    </TableCell>

                    <TableCell>
                      <Skeleton className="h-8 w-24" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredEvents.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={7}
                    className="text-center text-muted-foreground py-8"
                  >
                    {events.length === 0
                      ? "No events found. Create one to get started."
                      : "No events match your filters."}
                  </TableCell>
                </TableRow>
              ) : (
                filteredEvents.map((evt, index) => {
                  const count = evt.sponsors?.length ?? 0;
                  const isScraping = scrapingEventId === evt.id;
                  const isAutoScraping = autoScrapingIds.has(String(evt.id));
                  const portalLink = getEventField(evt, "sponsorsPortalLink");

                  return (
                    <TableRow key={`${evt.id}-${index}`}>
                      {/* Name */}
                      <TableCell className="font-semibold text-foreground">
                        {evt.name}
                        {evt.series && (
                          <Link
                            href={`/dashboard/trends/${evt.series.id}`}
                            className="mt-0.5 flex w-fit items-center gap-1 text-xs font-normal text-muted-foreground hover:text-foreground hover:underline"
                            title="Open sponsor trends for this series"
                          >
                            <TrendingUp className="h-3 w-3" aria-hidden />
                            {evt.series.name}
                            {/* Edition year = start date's year */}
                            {getEventField(evt, "startDate") ? ` · ${getEventField(evt, "startDate").slice(0, 4)}` : ""}
                          </Link>
                        )}
                      </TableCell>

                      {/* Dates */}
                      <TableCell className="text-sm text-muted-foreground">
                        {getEventField(evt, "startDate")} —{" "}
                        {getEventField(evt, "endDate")}
                      </TableCell>

                      {/* Location */}
                      <TableCell className="text-sm">{evt.location}</TableCell>

                      {/* Status */}
                      <TableCell>
                        <Badge
                          className={statusColors[evt.status]}
                          variant="outline"
                        >
                          {evt.status}
                        </Badge>
                      </TableCell>

                      {/* Event Type */}
                      <TableCell>
                        <Badge
                          className={
                            evt.isFree
                              ? statusColors["Free"]
                              : statusColors["Paid"]
                          }
                          variant="outline"
                        >
                          {evt.isFree ? (
                            <Gift className="h-3.5 w-3.5 mr-1" />
                          ) : (
                            <DollarSign className="h-3.5 w-3.5 mr-1" />
                          )}

                          {evt.isFree ? "Free" : "Paid"}
                        </Badge>
                      </TableCell>

                      {/* Sponsors */}
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="gap-1 text-primary"
                          onClick={() => openSheet(evt)}
                        >
                          {isAutoScraping ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Scraping…
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" />
                              {count} sponsors
                            </>
                          )}
                        </Button>
                      </TableCell>

                      {/* Actions */}
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {/* Scrape */}
                          {portalLink && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleScrape(evt)}
                              disabled={isScraping || isAutoScraping}
                              title="Scrape sponsors from portal"
                            >
                              {isScraping ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <RefreshCw className="h-4 w-4" />
                              )}
                            </Button>
                          )}

                          {/* Edit */}
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              setEditingEvent(evt);
                              setDialogOpen(true);
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>

                          {/* Delete */}
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button variant="ghost" size="icon">
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </AlertDialogTrigger>

                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  Delete &quot;{evt.name}&quot;?
                                </AlertDialogTitle>

                                <AlertDialogDescription>
                                  This action cannot be undone. All associated
                                  sponsor data will be removed.
                                </AlertDialogDescription>
                              </AlertDialogHeader>

                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancel</AlertDialogCancel>

                                <AlertDialogAction
                                  onClick={() => handleDelete(evt.id)}
                                >
                                  Delete
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination Footer */}
        <div className="flex-none flex items-center justify-between gap-4 border-t bg-muted/20 px-6 py-4 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Rows per page</span>

            <Select
              value={String(pageSize)}
              onValueChange={(value) => handlePageSizeChange(Number(value))}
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
              page={pagination.page}
              totalPages={Math.max(totalPages, 1)}
              totalItems={pagination.total}
              itemsPerPage={pageSize}
              onPageChange={(newPage) => setPage(newPage)}
            />
          </div>
        </div>
      </div>

      {/* Dialog */}
      <EventFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingEvent={editingEvent}
        onSave={handleFormSave}
      />

      {/* Sponsors Sheet */}
      <EventSponsorsSheet
        event={sheetEvent}
        onClose={() => setSheetEvent(null)}
        sponsors={sheetSponsors}
        logs={sheetLogs}
        loading={sheetLoading}
        loadingMore={sheetSponsorsLoadingMore}
        hasMore={sheetSponsorsHasMore}
        onLoadMore={loadMoreSheetSponsors}
        scrapingEventId={scrapingEventId}
        onScrape={handleScrape}
        getEventField={getEventField}
      />
    </div>
  );
}
