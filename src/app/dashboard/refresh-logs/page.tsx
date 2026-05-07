"use client";

import { useState, useEffect, useRef, useCallback } from "react";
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
  const [refreshLogs, setRefreshLogs] = useState<RefreshLog[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<string>("all");
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [eventMap, setEventMap] = useState<Record<string | number, string>>({});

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

  useEffect(() => {
    loadEvents(1);
    fetchAllScrapeLogs();
  }, []);

  useEffect(() => {
    // Build event map from loaded events
    const map: Record<string | number, string> = {};
    events.forEach((event) => {
      map[event.id] = event.name;
    });
    setEventMap(map);
  }, [events]);

  useEffect(() => {
    // Fetch history when date range or eventMap changes
    // Only fetch if eventMap is populated (events have been loaded)
    if (Object.keys(eventMap).length > 0) {
      fetchRefreshHistory();
    }
  }, [startDate, endDate, eventMap]);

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

    const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
    const isNearEnd = scrollWidth - scrollLeft - clientWidth < 100;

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

      // Transform API data to RefreshLog format
      const transformedLogs: RefreshLog[] = logsData.map((log: any) => ({
        id: log.id,
        event_id: log.event_id,
        event: eventMap[log.event_id] || `Event ${log.event_id}`,
        refreshedAt: new Date(log.scraped_at).toLocaleString("en-GB"),
        scrapedAt: log.scraped_at,
        status: log.changes_detected ? "changes" : "no_changes",
        summary: log.summary || (log.changes_detected ? "Changes detected" : "No changes detected"),
        changesDetected: log.changes_detected,
      }));

      setRefreshLogs(transformedLogs);
      console.log("Loaded refresh history:", transformedLogs);
    } catch (err) {
      console.error("Failed to fetch refresh history", err);
      setRefreshLogs([]);
    } finally {
      setIsLoadingHistory(false);
    }
  }, [startDate, endDate, eventMap]);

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

  return (
    <div className="flex flex-col gap-8 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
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
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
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

      {/* Manual Refresh by Event Section */}
      <div className="space-y-4">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold">Manual Refresh by Event</h2>
          <p className="text-sm text-muted-foreground">
            Trigger manual scrapes for individual events.
          </p>
        </div>

        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 overflow-x-auto pb-4"
        >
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
                <div className="col-span-full flex items-center justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                </div>
              )}
            </>
          )}
        </div>

        {!hasMore && events.length > 0 && (
          <p className="text-xs text-muted-foreground text-center py-2">
            No more events to load
          </p>
        )}
      </div>

      {/* Refresh History Section */}
      <div className="space-y-4">
        <div className="space-y-2">
          <h2 className="text-xl font-semibold">Refresh History</h2>
        </div>

        {/* Filters */}
        <div className="flex justify-end">
          <div className="flex flex-wrap gap-4 p-4 bg-muted/50 rounded-lg">
          {/* Event Filter */}
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium">Event</label>
            <Select value={selectedEvent} onValueChange={setSelectedEvent}>
              <SelectTrigger className="w-40">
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
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium">Status</label>
            <Select value={selectedStatus} onValueChange={setSelectedStatus}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="changes">Changes</SelectItem>
                <SelectItem value="no_changes">No Changes</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Date Range Filter */}
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium">From Date</label>
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                max={today}
                className="w-40"
              />
            </div>
          </div>

          {/* End Date Filter */}
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium">To Date</label>
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                max={today}
                className="w-40"
              />
            </div>
          </div>
          </div>
        </div>

        <div className="border rounded-lg overflow-hidden">
          {isLoadingHistory ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <Table className="table-fixed w-full">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-1/4">Event</TableHead>
                  <TableHead className="w-1/4">Refreshed At</TableHead>
                  <TableHead className="w-1/4">Status</TableHead>
                  <TableHead className="w-1/4">Summary</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLogs.length > 0 ? (
                  filteredLogs.map((log) => (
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
                      <TableCell className="text-sm text-muted-foreground truncate max-w-[400px]" title={log.summary}>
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
      </div>
    </div>
  );
}
