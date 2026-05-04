"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { CalendarDays, Lock, Sparkles } from "lucide-react";
import { fetchWithAuth } from "@/lib/utils";
import { EventPagination } from "@/components/events/EventPagination";
import { getEventStatus } from "@/lib/getEventStatus";

const ITEMS_PER_PAGE = 10;

interface EventRow {
  id: string | number;
  name: string;
  description?: string;
  location?: string;
  status: string;
  start_date?: string;
  end_date?: string;
  sponsors_portal_link?: string;
}

export function SubscriberEventsView() {
  const [events, setEvents] = useState<EventRow[]>([]);
  const [totalEventCount, setTotalEventCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({
    total: 0,
    totalPages: 0,
  });

  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [includePast, setIncludePast] = useState(true);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  useEffect(() => {
    loadData(1);
  }, []);

  const loadData = async (currentPage: number) => {
    setLoading(true);
    try {
      const [eventsRes, totalRes] = await Promise.all([
        fetchWithAuth(
          `/api/events?role=subscriber&limit=${ITEMS_PER_PAGE}&page=${currentPage}`,
        ),
        fetchWithAuth("/api/events?limit=1"),
      ]);

      const [eventsData, totalData] = await Promise.all([
        eventsRes.json(),
        totalRes.json(),
      ]);

      const userEvents: EventRow[] = eventsData.data || [];
      const allEventsTotal: number = totalData.pagination?.total ?? 0;
      const subscribedTotal: number = eventsData.pagination?.total ?? 0;
      const totalPages: number = eventsData.pagination?.totalPages ?? 0;

      setEvents(userEvents);
      setTotalEventCount(allEventsTotal);
      setPagination({ total: subscribedTotal, totalPages });
      setPage(currentPage);
    } catch (err) {
      console.error("Failed to load subscriber events", err);
    } finally {
      setLoading(false);
    }
  };

  const handlePageChange = (newPage: number) => {
    loadData(newPage);
  };

  const unsubscribedCount = Math.max(0, totalEventCount - pagination.total);

  const filteredEvents = useMemo(() => {
    return events.filter((evt) => {
      if (!includePast && evt.status === "Completed") return false;
      if (statusFilter && evt.status !== statusFilter) return false;
      if (
        search &&
        !(
          evt.name.toLowerCase().includes(search.toLowerCase()) ||
          (evt.location?.toLowerCase().includes(search.toLowerCase()) ??
            false) ||
          (evt.description?.toLowerCase().includes(search.toLowerCase()) ??
            false)
        )
      )
        return false;
      if (fromDate && evt.start_date && evt.start_date < fromDate) return false;
      if (toDate && evt.end_date && evt.end_date > toDate) return false;
      return true;
    });
  }, [events, includePast, statusFilter, search, fromDate, toDate]);

  return (
    <div className="p-6 space-y-5">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">My Events</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          Event data for the events you&apos;re subscribed to.
        </p>
      </div>

      {/* Banner */}
      {!loading && unsubscribedCount > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50 px-5 py-3.5 gap-4">
          <div className="flex items-center gap-3">
            <Sparkles className="h-5 w-5 text-blue-500 shrink-0" />
            <div>
              <p className="font-semibold text-blue-900 text-sm">
                More event sponsors available!
              </p>
              <p className="text-xs text-blue-700 mt-0.5">
                {unsubscribedCount} additional event
                {unsubscribedCount !== 1 ? "s" : ""} with sponsor data —
                subscribe to unlock.
              </p>
            </div>
          </div>
          <Button asChild size="sm" className="shrink-0">
            <Link href="/dashboard/subscribe">Browse &amp; Subscribe</Link>
          </Button>
        </div>
      )}

      {/* Filter panel */}
      <div className="rounded-lg border bg-card p-4 space-y-3">
        <p className="text-sm font-medium text-foreground">Filter by Events</p>

        <div className="flex flex-wrap gap-2">
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All statuses</option>
            <option value="Active">Active</option>
            <option value="Upcoming">Upcoming</option>
            <option value="Completed">Completed</option>
          </select>

          <Input
            placeholder="Search event name or location..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 min-w-[240px]"
          />
        </div>

        {/* Include past + date range */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <Switch
              id="include-past"
              checked={includePast}
              onCheckedChange={setIncludePast}
            />
            <Label
              htmlFor="include-past"
              className="text-sm cursor-pointer select-none"
            >
              Include past events
            </Label>
          </div>

          <div className="flex items-center gap-2">
            {/* From date */}
            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs pointer-events-none"
                tabIndex={-1}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                {fromDate || "From date"}
              </Button>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer w-full"
                title="From date"
              />
            </div>

            <span className="text-sm text-muted-foreground">to</span>

            {/* To date */}
            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs pointer-events-none"
                tabIndex={-1}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                {toDate || "To date"}
              </Button>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="absolute inset-0 opacity-0 cursor-pointer w-full"
                title="To date"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="rounded-lg border overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="font-semibold text-foreground">
                  Event
                </TableHead>
                <TableHead className="font-semibold text-foreground">
                  Dates
                </TableHead>
                <TableHead className="font-semibold text-foreground">
                  Location
                </TableHead>
                <TableHead className="font-semibold text-foreground">
                  Status
                </TableHead>
                <TableHead className="font-semibold text-foreground">
                  Sponsors Portal
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: ITEMS_PER_PAGE }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Skeleton className="h-8 w-8 rounded-full shrink-0" />
                        <Skeleton className="h-4 w-48" />
                      </div>
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-36" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-20" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-32" />
                    </TableCell>
                  </TableRow>
                ))
              ) : filteredEvents.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-16 text-center">
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                      <Sparkles className="h-8 w-8 opacity-20" />
                      <p className="text-sm font-medium">
                        No subscribed events found
                      </p>
                      <p className="text-xs opacity-70">
                        Adjust your filters or visit the subscribe page to add
                        more events.
                      </p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                filteredEvents.map((evt) => (
                  <TableRow
                    key={evt.id}
                    className="hover:bg-muted/20 transition-colors"
                  >
                    <TableCell className="font-medium text-sm">
                      {evt.name}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {evt.start_date || "—"} – {evt.end_date || "—"}
                    </TableCell>
                    <TableCell className="text-sm">
                      {evt.location || "—"}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={
                          getEventStatus( evt.start_date, evt.end_date ) === "Completed"
                            ? "bg-gray-100 text-gray-800 border-gray-200"
                            : getEventStatus( evt.start_date, evt.end_date ) === "Active"
                              ? "bg-green-100 text-green-800 border-green-200"
                              : "bg-blue-100 text-blue-800 border-blue-200"
                        }
                      >
                        {getEventStatus( evt.start_date, evt.end_date )}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      {evt.sponsors_portal_link ? (
                        <a
                          href={evt.sponsors_portal_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary hover:underline"
                        >
                          View portal
                        </a>
                      ) : (
                        <span className="text-muted-foreground">
                          Not available
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Results summary + page controls — always visible when data loaded */}
        {!loading && pagination.total > 0 && (
          <div className="flex items-center justify-between border-t px-4 py-3 bg-muted/20 gap-4 flex-wrap">
            <span className="text-sm text-muted-foreground">
              Showing{" "}
              <span className="font-medium text-foreground">
                {(page - 1) * ITEMS_PER_PAGE + 1}
              </span>
              {" – "}
              <span className="font-medium text-foreground">
                {Math.min(page * ITEMS_PER_PAGE, pagination.total)}
              </span>
              {" of "}
              <span className="font-medium text-foreground">
                {pagination.total}
              </span>{" "}
              event{pagination.total !== 1 ? "s" : ""}
            </span>

            <EventPagination
              page={page}
              totalPages={pagination.totalPages}
              totalItems={pagination.total}
              itemsPerPage={ITEMS_PER_PAGE}
              onPageChange={handlePageChange}
            />
          </div>
        )}

        {!loading && unsubscribedCount > 0 && (
          <div className="flex items-center gap-2 border-t px-4 py-3 text-sm text-muted-foreground bg-muted/20">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>
              {unsubscribedCount} more event{unsubscribedCount !== 1 ? "s" : ""}{" "}
              available — subscribe to unlock.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
