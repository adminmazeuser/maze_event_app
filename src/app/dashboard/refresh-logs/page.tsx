"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { RefreshCw, AlertTriangle, CheckCircle, Clock, Loader2, Calendar } from "lucide-react";
import { Input } from "@/components/ui/input";
import { fetchEventsApiforSubscribe } from "@/lib/api";
import { fetchWithAuth } from "@/lib/utils";
import { toast } from "sonner";
import { EventPagination } from "@/components/events/EventPagination";

const HISTORY_PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const DEFAULT_HISTORY_PAGE_SIZE = HISTORY_PAGE_SIZE_OPTIONS[0];

interface Event {
  id: string | number;
  name: string;
  lastRefresh: string | null;
  start_date?: string;
  location?: string;
  status?: string;
}

interface RefreshLog {
  id: string | number;
  event_id: string | number;
  event: string;
  refreshedAt: string;
  scrapedAt: string;
  status: "changes" | "no_changes";
  summary: string;
  changesDetected: boolean;
}



export default function RefreshLogsPage() {
  // Raw history rows from the API; event names are filled in at render time
  // (below), so the history doesn't wait for, or re-fetch after, the names.
  const [historyRows, setHistoryRows] = useState<any[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<string>("all");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);
  const [eventMap, setEventMap] = useState<Record<string | number, string>>({});
  // Names of ALL events (incl. Completed), so every log shows its event name
  const [allEventNames, setAllEventNames] = useState<Record<string | number, string>>({});

  // Date filter states (default 3 days)
  const [startDate, setStartDate] = useState<string>(() => {
    const date = new Date();
    date.setDate(date.getDate() - 2); // 2 days ago (default 3 days = today, yesterday, day before)
    return date.toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0]; // today
  });
  // Today's date used to prevent selecting future dates
  const today = new Date().toISOString().split('T')[0];

  // Manual Refresh by Event states
  const [events, setEvents] = useState<Event[]>([]);
  const [eventsLoading, setEventsLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [hasMore, setHasMore] = useState(true);
  const [scrapeLogs, setScrapeLogs] = useState<Record<string | number, string>>({});
  const [scrapingEventId, setScrapingEventId] = useState<string | number | null>(null);
  const [lastRefreshTime, setLastRefreshTime] = useState<string>("Never");
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const ITEMS_PER_PAGE = 12;

  // Refresh History pagination (client-side)
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState<number>(
    DEFAULT_HISTORY_PAGE_SIZE,
  );

  useEffect(() => {
    loadEvents(1);
    fetchAllScrapeLogs();

    // The refresh cards only list Active/Upcoming events; the history needs
    // the names of every event, including Completed ones.
    fetchWithAuth("/api/events/list?includePast=true&limit=1000")
      .then((res) => (res.ok ? res.json() : null))
      .then((res) => {
        const map: Record<string | number, string> = {};
        (res?.data || []).forEach((event: { id: number; name: string }) => {
          map[event.id] = event.name;
        });
        setAllEventNames(map);
      })
      .catch((err) => console.error("Failed to fetch event names", err));
  }, []);

  useEffect(() => {
    // Build event map from all event names plus the loaded refresh cards
    const map: Record<string | number, string> = { ...allEventNames };
    events.forEach((event) => {
      map[event.id] = event.name;
    });
    setEventMap(map);
  }, [events, allEventNames]);

  useEffect(() => {
    // Fetch history on load and when the date range changes, in parallel with
    // the event lists (names are applied when rendering)
    fetchRefreshHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate]);

  const fetchAllScrapeLogs = useCallback(async () => {
    try {
      const res = await fetchWithAuth("/api/scrape-logs?limit=100");
      console.log("Scrape logs response:", res);
      
      // Parse the response as JSON
      const jsonData = await res.json();
      console.log("Parsed JSON data:", jsonData);
      
      let logsData = jsonData;
      if (jsonData && jsonData.data) {
        logsData = jsonData.data;
      }
      
      if (logsData && Array.isArray(logsData)) {
        const logsMap: Record<string | number, string> = {};
        let mostRecentDate: Date | null = null;
        
        // Build map of event_id -> most recent scraped_at time
        // Since API returns sorted by date (most recent first), we only keep the first occurrence of each event_id
        logsData.forEach((log: any) => {
          if (log.event_id && !logsMap[log.event_id] && log.scraped_at) {
            const formattedDate = new Date(log.scraped_at).toLocaleDateString("en-GB", {
              day: "2-digit",
              month: "short",
              year: "numeric",
            });
            logsMap[log.event_id] = formattedDate;
            console.log(`Event ${log.event_id}: ${formattedDate}`);
          }
          
          // Track the most recent scrape time across all events
          if (log.scraped_at) {
            const scrapedDate = new Date(log.scraped_at);
            if (!mostRecentDate || scrapedDate > mostRecentDate) {
              mostRecentDate = scrapedDate;
            }
          }
        });
        
        // Format and set the most recent refresh time
        if (mostRecentDate) {
          const formattedLastRefresh = new Date(mostRecentDate).toLocaleDateString("en-GB", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          });
          setLastRefreshTime(formattedLastRefresh);
        }
        
        console.log("Final logsMap:", logsMap);
        setScrapeLogs(logsMap);
      }
    } catch (err) {
      console.error("Failed to fetch all scrape logs", err);
    }
  }, []);

  const loadEvents = useCallback(async (page: number) => {
    try {
      setEventsLoading(true);
      const res = await fetchEventsApiforSubscribe({
        page,
        limit: ITEMS_PER_PAGE,
      });

      // Only include active or incoming/upcoming events for manual refresh
      const filteredData = (res.data || []).filter((event: any) => {
        const status = (event.status || "").toString().toLowerCase();
        return (
          status === "active" ||
          status === "upcoming" ||
          status === "incoming"
        );
      });

      const newEvents: Event[] = filteredData.map((event: any) => ({
        id: event.id,
        name: event.name,
        lastRefresh: event.last_refresh || null,
        start_date: event.start_date,
        location: event.location,
        status: event.status,
      }));

      if (page === 1) {
        setEvents(newEvents);
      } else {
        setEvents((prev) => [...prev, ...newEvents]);
      }

      setCurrentPage(page);
      setTotalPages(res.pagination?.total_pages || 1);
      setHasMore(page < (res.pagination?.total_pages || 1));
    } catch (err) {
      console.error("Failed to fetch events", err);
    } finally {
      setEventsLoading(false);
    }
  }, []);

  const handleScroll = useCallback(() => {
    if (!scrollContainerRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = scrollContainerRef.current;
    const isNearEnd = scrollHeight - scrollTop - clientHeight < 100;

    if (isNearEnd && hasMore && !eventsLoading) {
      loadEvents(currentPage + 1);
    }
  }, [hasMore, eventsLoading, currentPage, loadEvents]);

  const handleRefreshAll = async () => {
    setIsRefreshing(true);
    try {
      const response = await fetchWithAuth("/api/scrape-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to scrape all events");
      }

      const result = await response.json();
      const { stats, summaries } = result;

      console.log("[RefreshAll] Results:", result);

      // Build summary message
      let message = `Refresh Complete!\n`;
      message += `✓ Scraped: ${stats.totalScraped}\n`;
      message += `⊗ Skipped: ${stats.totalSkipped}\n`;
      message += `Added: ${stats.totalAdded} | Updated: ${stats.totalModified} | Removed: ${stats.totalRemoved}`;

      toast.success(message);

      // Refresh scrape logs after successful scrape
      await fetchAllScrapeLogs();
    } catch (error: any) {
      console.error("[RefreshAll] Error:", error);
      toast.error(error.message || "Failed to refresh all events");
    } finally {
      setIsRefreshing(false);
    }
  };

  const scrapeEvent = useCallback(async (eventId: string | number) => {
    try {
      const response = await fetchWithAuth("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_id: eventId }),
      });
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || "Failed to scrape sponsors");
      }
      const result = await response.json();
      const { changes } = result;
      const totalChanges = changes.added + changes.modified + changes.removed;
      
      if (totalChanges > 0) {
        toast.success(
          `Scrape complete: ${changes.added} added, ${changes.modified} updated, ${changes.removed} removed`
        );
      } else {
        toast.success("Scrape complete: no changes detected");
      }
      
      // Refresh scrape logs after successful scrape
      await fetchAllScrapeLogs();
    } catch (error: any) {
      toast.error(error.message || "Scrape failed");
    }
  }, []);

  const handleRefreshEvent = useCallback(async (eventId: string | number) => {
    setScrapingEventId(eventId);
    try {
      await scrapeEvent(eventId);
    } finally {
      setScrapingEventId(null);
    }
  }, [scrapeEvent]);

  const fetchRefreshHistory = useCallback(async () => {
    try {
      setIsLoadingHistory(true);
      const response = await fetchWithAuth(`/api/scrape-logs?limit=1000&startDate=${startDate}&endDate=${endDate}`);
      
      if (!response.ok) {
        throw new Error("Failed to fetch refresh history");
      }

      const data = await response.json();
      let logsData = data.data || data;
      
      if (!Array.isArray(logsData)) {
        logsData = [];
      }

      setHistoryRows(logsData);
    } catch (err) {
      console.error("Failed to fetch refresh history", err);
      setHistoryRows([]);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [startDate, endDate]);

  // Transform API data to RefreshLog format (with the current event names)
  const refreshLogs: RefreshLog[] = useMemo(
    () =>
      historyRows.map((log: any) => ({
        id: log.id,
        event_id: log.event_id,
        // Logs outlive their event when it is deleted
        event: eventMap[log.event_id] || `Deleted event (#${log.event_id})`,
        refreshedAt: new Date(log.scraped_at).toLocaleString("en-GB"),
        scrapedAt: log.scraped_at,
        status: log.changes_detected ? "changes" : "no_changes",
        summary: log.summary || (log.changes_detected ? "Changes detected" : "No changes detected"),
        changesDetected: log.changes_detected,
      })),
    [historyRows, eventMap],
  );

  const filteredLogs = refreshLogs.filter((log) => {
    // Filter by event
    if (selectedEvent !== "all" && log.event !== selectedEvent) {
      return false;
    }
    // Filter by status
    if (selectedStatus === "changes" && log.status !== "changes") {
      return false;
    }
    if (selectedStatus === "no_changes" && log.status !== "no_changes") {
      return false;
    }
    // Filter by date range (client-side safety check)
    const logDate = log.scrapedAt ? new Date(log.scrapedAt).toISOString().split('T')[0] : null;
    if (!logDate) {
      return false;
    }
    const start = new Date(startDate).toISOString().split('T')[0];
    const end = new Date(endDate).toISOString().split('T')[0];
    if (logDate < start || logDate > end) {
      return false;
    }
    return true;
  });

  const totalRefreshes = filteredLogs.length;
  const changesDetected = filteredLogs.filter(
    (log) => log.status === "changes"
  ).length;
  const eventsTracked = new Set(filteredLogs.map((log) => log.event)).size;

  // Reset to page 1 whenever filters or page size change
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHistoryPage(1);
  }, [selectedEvent, selectedStatus, startDate, endDate, historyPageSize]);

  const historyTotalPages =
    historyPageSize > 0 ? Math.max(1, Math.ceil(totalRefreshes / historyPageSize)) : 1;
  const safeHistoryPage = Math.min(historyPage, historyTotalPages);
  const historyStart = (safeHistoryPage - 1) * historyPageSize;
  const paginatedLogs = filteredLogs.slice(historyStart, historyStart + historyPageSize);

  return (
    <div className="flex h-[calc(100dvh-64px)] flex-col gap-6 overflow-y-auto p-6">
      {/* Header */}
      <div className="flex flex-none items-center justify-between">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Refresh Logs</h1>
          <p className="text-muted-foreground">
            Track sponsor data refreshes and trigger manual scrapes per event.
          </p>
        </div>
        <Button
          onClick={handleRefreshAll}
          disabled={isRefreshing}
          className="gap-2"
          size="lg"
        >
          <RefreshCw className={`h-5 w-5 ${isRefreshing ? "animate-spin" : ""}`} />
          Refresh All Events
        </Button>
      </div>

      {/* Stats Cards */}
      <div className="grid flex-none grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Total Refreshes
            </CardTitle>
            <RefreshCw className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalRefreshes}</div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Changes Detected
            </CardTitle>
            <AlertTriangle className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-destructive">
              {changesDetected}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Events Tracked</CardTitle>
            <CheckCircle className="h-4 w-4 text-green-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">
              {eventsTracked}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Last Refresh</CardTitle>
            <Clock className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-sm font-bold">{lastRefreshTime}</div>
          </CardContent>
        </Card>
      </div>

      {/* Single scroll region — begins at Manual Refresh by Event */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex flex-1 min-h-0 flex-col gap-6 overflow-y-auto pr-1 [&::-webkit-scrollbar]:hidden"
        style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
      >
        {/* Manual Refresh by Event Section */}
        <div className="flex flex-none flex-col gap-3">
          <div className="space-y-2">
            <h2 className="text-xl font-semibold">Manual Refresh by Event</h2>
            <p className="text-sm text-muted-foreground">
              Trigger manual scrapes for individual events.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {eventsLoading && events.length === 0 ? (
              <div className="col-span-full flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <>
                {events.map((event) => (
                  <Card key={event.id} className="flex flex-col h-full">
                    <CardContent className="p-2 flex-1 flex flex-row items-center justify-between gap-3">
                      <div className="flex-1 min-w-0">
                        <h2 className="font-medium text-xs line-clamp-2">{event.name}</h2>
                        <p className="text-xs text-muted-foreground mt-1">
                          {scrapeLogs[event.id]
                            ? `Last: ${scrapeLogs[event.id]}`
                            : "Never refreshed"}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="flex-shrink-0"
                        disabled={scrapingEventId === event.id}
                        onClick={() => handleRefreshEvent(event.id)}
                      >
                        {scrapingEventId === event.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RefreshCw className="h-4 w-4" />
                        )}
                      </Button>
                    </CardContent>
                  </Card>
                ))}
                {eventsLoading && events.length > 0 && (
                  <div className="col-span-full flex items-center justify-center py-4">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                )}
              </>
            )}
          </div>

          {!hasMore && events.length > 0 && (
            <p className="text-xs text-muted-foreground text-center">
              No more events to load
            </p>
          )}
        </div>

      {/* Refresh History — inside the combined scroll, but bounded so the
          table doesn't push the outer scroll way down. Table rows scroll
          internally if there are more than fit. */}
      <Card className="flex flex-none flex-col max-h-[520px] overflow-hidden">
        <CardHeader className="flex-none">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <CardTitle className="text-xl">Refresh History</CardTitle>

            <div className="flex flex-wrap items-end gap-3">
              {/* Event Filter */}
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-muted-foreground">
                  Event
                </label>
                <Select value={selectedEvent} onValueChange={setSelectedEvent}>
                  <SelectTrigger className="h-9 w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Events</SelectItem>
                    {Array.from(Object.values(eventMap)).map((eventName, idx) => (
                      <SelectItem key={idx} value={eventName}>
                        {eventName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Status Filter */}
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-muted-foreground">
                  Status
                </label>
                <Select value={selectedStatus} onValueChange={setSelectedStatus}>
                  <SelectTrigger className="h-9 w-36">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="changes">Changes</SelectItem>
                    <SelectItem value="no_changes">No Changes</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* From Date */}
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-muted-foreground">
                  From
                </label>
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    max={today}
                    className="h-9 w-36"
                  />
                </div>
              </div>

              {/* To Date */}
              <div className="flex flex-col gap-1">
                <label className="text-xs font-medium text-muted-foreground">
                  To
                </label>
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    max={today}
                    className="h-9 w-36"
                  />
                </div>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-1 min-h-0 flex-col overflow-hidden p-0">
          <div className="h-full min-h-0 overflow-x-auto overflow-y-auto">
            {isLoadingHistory ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <Table stickyHeader containerClassName="overflow-visible" className="table-fixed w-full">
                <TableHeader className="border-b">
                  <TableRow>
                    <TableHead className="w-1/4">Event</TableHead>
                    <TableHead className="w-1/4">Refreshed At</TableHead>
                    <TableHead className="w-1/4">Status</TableHead>
                    <TableHead className="w-1/4">Summary</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedLogs.length > 0 ? (
                    paginatedLogs.map((log) => (
                      <TableRow key={`${log.id}-${log.event_id}`}>
                        <TableCell className="font-medium truncate max-w-[200px]">
                          {log.event}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground w-1/4">
                          {log.refreshedAt}
                        </TableCell>
                        <TableCell className="w-1/4">
                          <Badge
                            variant={
                              log.status === "changes"
                                ? "destructive"
                                : "secondary"
                            }
                          >
                            {log.status === "changes"
                              ? "Changes"
                              : "No Changes"}
                          </Badge>
                        </TableCell>
                        <TableCell
                          className="text-sm text-muted-foreground truncate max-w-[400px]"
                          title={log.summary}
                        >
                          {log.summary}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center py-8 text-muted-foreground">
                        No refresh history found for the selected filters.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            )}
          </div>
        </CardContent>

        {/* Pagination footer */}
        {!isLoadingHistory && totalRefreshes > 0 && (
          <div className="flex-none border-t bg-muted/20 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <span className="text-sm text-muted-foreground">Rows per page</span>
                <Select
                  value={String(historyPageSize)}
                  onValueChange={(value) => setHistoryPageSize(Number(value))}
                >
                  <SelectTrigger className="h-8 w-[80px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {HISTORY_PAGE_SIZE_OPTIONS.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="min-w-[200px] flex-1">
                <EventPagination
                  page={safeHistoryPage}
                  totalPages={historyTotalPages}
                  totalItems={totalRefreshes}
                  itemsPerPage={historyPageSize}
                  onPageChange={setHistoryPage}
                />
              </div>
            </div>
          </div>
        )}
      </Card>
      </div>
    </div>
  );
}
