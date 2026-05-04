"use client";

import { useState, useEffect, useCallback } from "react";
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
  Eye,
  Pencil,
  Trash2,
  RefreshCw,
  Loader2,
  DollarSign,
  Gift,
} from "lucide-react";
import { toast } from "sonner";
import { cn, fetchWithAuth } from "@/lib/utils";
import { EventPagination } from "./EventPagination";
import { EventsHeader } from "./EventsHeader";
import { EventsFilters } from "./EventsFilters";
import { EventFormDialog } from "./EventFormDialog";
import { EventSponsorsSheet } from "./EventSponsorsSheet";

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

const ITEMS_PER_PAGE = 10;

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
  return response.json();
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

const fetchSponsorsForEvent = async (
  eventId: string | number
): Promise<AdminSponsor[]> => {
  const response = await fetchWithAuth(`/api/sponsors?event_id=${eventId}`);
  if (!response.ok) return [];
  const data = await response.json();
  return data.data || [];
};

const fetchScrapeLogsForEvent = async (
  eventId: string | number
): Promise<ScrapeLog[]> => {
  const response = await fetchWithAuth(
    `/api/scrape-logs?event_id=${eventId}&limit=10`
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
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: ITEMS_PER_PAGE,
    total: 0,
  });
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AdminEvent | null>(null);
  const [sheetEvent, setSheetEvent] = useState<AdminEvent | null>(null);
  const [sheetSponsors, setSheetSponsors] = useState<AdminSponsor[]>([]);
  const [sheetLogs, setSheetLogs] = useState<ScrapeLog[]>([]);
  const [sheetLoading, setSheetLoading] = useState(false);
  const [sponsorCounts, setSponsorCounts] = useState<Record<string, number>>(
    {}
  );
  const [scrapingEventId, setScrapingEventId] = useState<
    string | number | null
  >(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");

  const fetchEvents = useCallback(
    async (page = 1) => {
      setLoading(true);
      try {
        const response = await fetchWithAuth(
          `/api/events?page=${page}&limit=${ITEMS_PER_PAGE}&role=admin`
        );
        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || "Failed to fetch events");
        }
        const data = await response.json();
        setEvents(data.data || []);
        setPagination((prev) => ({
          ...prev,
          page,
          total: data.pagination?.total || 0,
        }));
      } catch (error: any) {
        toast.error(error.message || "Failed to load events");
        setEvents([]);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchEvents(1);
  }, [fetchEvents]);

  useEffect(() => {
    const loadCounts = async () => {
      try {
        const response = await fetchWithAuth("/api/sponsors?limit=10000");
        if (!response.ok) {
          setSponsorCounts({});
          return;
        }
        const data = await response.json();
        const allSponsors: AdminSponsor[] = data.data || [];
        const counts: Record<string, number> = {};
        for (const sp of allSponsors) {
          const key = String(sp.event_id);
          counts[key] = (counts[key] || 0) + 1;
        }
        setSponsorCounts(counts);
      } catch {
        setSponsorCounts({});
      }
    };
    if (events.length > 0) loadCounts();
  }, [events]);

  const openSheet = async (evt: AdminEvent) => {
    setSheetEvent(evt);
    setSheetLoading(true);
    setSheetLogs([]);
    try {
      const [sponsors, logs] = await Promise.all([
        fetchSponsorsForEvent(evt.id),
        fetchScrapeLogsForEvent(evt.id),
      ]);
      setSheetSponsors(sponsors);
      setSheetLogs(logs);
    } catch {
      setSheetSponsors([]);
      setSheetLogs([]);
    } finally {
      setSheetLoading(false);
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
          `Scrape complete: ${changes.added} added, ${changes.modified} updated, ${changes.removed} removed`
        );
      } else {
        toast.success("Scrape complete: no changes detected");
      }
      const [sponsors, logs] = await Promise.all([
        fetchSponsorsForEvent(evt.id),
        fetchScrapeLogsForEvent(evt.id),
      ]);
      setSponsorCounts((prev) => ({
        ...prev,
        [String(evt.id)]: sponsors.length,
      }));
      if (sheetEvent && String(sheetEvent.id) === String(evt.id)) {
        setSheetSponsors(sponsors);
        setSheetLogs(logs);
      }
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
        const newEvent = await createEvent({
          name: formData.name,
          description: formData.description,
          start_date: formData.startDate,
          end_date: formData.endDate,
          location: formData.location,
          sponsors_portal_link: formData.sponsorsPortalLink,
          status: formData.status,
          isFree: formData.isFree,
        });
        setEvents((prev) => [...prev, newEvent]);
        toast.success("Event created successfully");
      }
      await fetchEvents(pagination.page);
    } catch (error: any) {
      throw error;
    }
  };

  const handleDelete = async (id: string | number) => {
    try {
      await deleteEvent(id);
      setEvents((prev) => prev.filter((e) => e.id !== id));
      toast.success("Event deleted");
    } catch (error: any) {
      toast.error(error.message || "Failed to delete event");
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchEvents(pagination.page);
      toast.success("Events refreshed");
    } catch {
      toast.error("Failed to refresh events");
    } finally {
      setRefreshing(false);
    }
  };

  const filteredEvents = events.filter((evt) => {
    if (filterStatus !== "all" && evt.status !== filterStatus) return false;
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      return (
        evt.name.toLowerCase().includes(query) ||
        evt.location.toLowerCase().includes(query)
      );
    }
    return true;
  });

  const totalPages = Math.ceil(pagination.total / ITEMS_PER_PAGE);
  const displayStart = (pagination.page - 1) * ITEMS_PER_PAGE + 1;
  const displayEnd = Math.min(
    pagination.page * ITEMS_PER_PAGE,
    pagination.total
  );

  return (
    <div className="flex flex-col h-[calc(100vh-64px)] overflow-hidden">
      {/* Fixed header */}
      <div className="flex-none px-6 pt-6 pb-4 border-b bg-background">
        <EventsHeader
          onRefresh={handleRefresh}
          refreshing={refreshing}
          onAddEvent={() => {
            setEditingEvent(null);
            setDialogOpen(true);
          }}
        />
      </div>

      {/* Fixed filters */}
      <div className="flex-none px-6 py-4 border-b bg-muted/5">
        <EventsFilters
          filterStatus={filterStatus}
          onStatusChange={setFilterStatus}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
        />
      </div>

      {/* Scrollable events table */}
      <div className="flex-1 min-h-0 overflow-hidden">
        <div className="h-full overflow-y-auto">
          <Table>
            <TableHeader className="sticky top-0 z-20 bg-background border-b shadow-sm">
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Sponsors</TableHead>
              <TableHead className="text-center">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: ITEMS_PER_PAGE }).map((_, i) => (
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
                const count = sponsorCounts[String(evt.id)] ?? 0;
                const isScraping = scrapingEventId === evt.id;
                const portalLink = getEventField(evt, "sponsorsPortalLink");
                return (
                  <TableRow key={`${evt.id}-${index}`}>
                    <TableCell className="font-medium">{evt.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {getEventField(evt, "startDate")} –{" "}
                      {getEventField(evt, "endDate")}
                    </TableCell>
                    <TableCell className="text-sm">{evt.location}</TableCell>
                    <TableCell>
                      <Badge
                        className={statusColors[evt.status]}
                        variant="outline"
                      >
                        {evt.status}
                      </Badge>
                    </TableCell>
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
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="gap-1 text-primary"
                          onClick={() => openSheet(evt)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          {count} sponsors
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        {portalLink && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleScrape(evt)}
                            disabled={isScraping}
                            title="Scrape sponsors from portal"
                          >
                            {isScraping ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <RefreshCw className="h-4 w-4" />
                            )}
                          </Button>
                        )}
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
      </div>

      {/* Fixed pagination footer */}
      <div className="flex-none flex items-center justify-between border-t bg-muted/20 px-6 py-3 gap-4 flex-wrap">
        <span className="text-sm text-muted-foreground">
          Showing{" "}
          <span className="font-medium text-foreground">{displayStart}</span>
          {" – "}
          <span className="font-medium text-foreground">{displayEnd}</span>
          {" of "}
          <span className="font-medium text-foreground">{pagination.total}</span>
          {" event"}
          {pagination.total !== 1 ? "s" : ""}
        </span>

        {totalPages > 1 && (
          <EventPagination
            page={pagination.page}
            totalPages={totalPages}
            totalItems={pagination.total}
            itemsPerPage={ITEMS_PER_PAGE}
            onPageChange={(page) => fetchEvents(page)}
          />
        )}
      </div>

      {/* Dialogs and Sheets */}
      <EventFormDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editingEvent={editingEvent}
        onSave={handleFormSave}
      />

      <EventSponsorsSheet
        event={sheetEvent}
        onClose={() => setSheetEvent(null)}
        sponsors={sheetSponsors}
        logs={sheetLogs}
        loading={sheetLoading}
        scrapingEventId={scrapingEventId}
        onScrape={handleScrape}
        getEventField={getEventField}
      />
    </div>
  );
}
