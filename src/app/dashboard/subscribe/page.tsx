"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchWithAuth } from "@/lib/utils";
import { CalendarCheck2, Loader2, Search, X, AlertCircle } from "lucide-react";
import { getUserFromCookie } from "@/lib/getUserFromCookie";
import { ViewToggle } from "@/components/events/ViewToggle";
import { EventsTable } from "@/components/events/EventsTable";
import { EventCard, EventCardSkeleton } from "@/components/events/EventCard";
import { EventPagination } from "@/components/events/EventPagination";
import { SubscribeEvent, ViewMode } from "@/components/events/types";

const STATUS_OPTIONS = [
  { label: "All Statuses", value: "" },
  { label: "Active", value: "Active" },
  { label: "Upcoming", value: "Upcoming" },
  { label: "Completed", value: "Completed" },
];

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const DEFAULT_PAGE_SIZE = PAGE_SIZE_OPTIONS[0];

export default function SubscribePage() {
  const [events, setEvents] = useState<SubscribeEvent[]>([]);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Confirmation modal
  const [pendingEventId, setPendingEventId] = useState<string | number | null>(
    null,
  );
  const [isAdding, setIsAdding] = useState(true);

  // Filters
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [fromDate, setFromDate] = useState<Date | null>(null);
  const [toDate, setToDate] = useState<Date | null>(null);
  const [showFromCalendar, setShowFromCalendar] = useState(false);
  const [showToCalendar, setShowToCalendar] = useState(false);
  const[totalPages,setTotalPages] = useState(0);

  // View & pagination
  const [view, setView] = useState<ViewMode>("list");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [total,setTotal] = useState(0);

  const loadEvents = useCallback(
    async (pageNo: number) => {
    setLoading(true);
    try {
      const query = new URLSearchParams();
      query.set("page", String(pageNo));
      query.set("limit", String(pageSize));

      if (search.trim()) query.set("location", search.trim());
      if (status) query.set("status", status);
      if (fromDate) query.set("start_date", fromDate.toISOString().slice(0, 10));
      if (toDate) query.set("end_date", toDate.toISOString().slice(0, 10));

      const res = await fetchWithAuth(`/api/subscribe-event?${query.toString()}`);
      const data = await res.json();
      console.log("data================>",data)
      const allEvents: SubscribeEvent[] = data?.data || [];
      const currentUser = getUserFromCookie();
      const currentUserId = currentUser?.id;
      setTotal(data.pagination.total)
      setTotalPages(data.pagination.totalPages)
      const enriched = allEvents.map((e) => ({
        ...e,
        isSubscribe:
          currentUserId != null && String(e.user_id) === String(currentUserId),
      }));

      const subscribedIds = enriched
        .filter((e) => e.isSubscribe)
        .map((e) => e.id);

      setEvents(enriched);
      setSelected(new Set(subscribedIds));
      // debug: log events and subscription info
      console.log("SubscribePage: total events ->", allEvents.length);
      console.log("SubscribePage: enriched events ->", enriched);
      console.log("SubscribePage: subscribedIds ->", subscribedIds);
    } catch (err) {
      console.error("Failed to fetch events", err);
      setEvents([]);
    } finally {
      setLoading(false);
    }
    },
    [fromDate, search, status, toDate, pageSize],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadEvents(page);
  }, [loadEvents, page]);

  const handleCheck = (id: string | number) => {
    const isCurrentlySelected = selected.has(id);
    setPendingEventId(id);
    setIsAdding(!isCurrentlySelected);
  };

  const handleConfirmSubscription = () => {
    if (pendingEventId === null) return;

    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(pendingEventId)) {
        next.delete(pendingEventId);
      } else {
        next.add(pendingEventId);
      }
      return next;
    });

    setPendingEventId(null);
  };

  const handleCancelSubscription = () => {
    setPendingEventId(null);
  };

  const pendingEvent = pendingEventId
    ? events.find((e) => e.id === pendingEventId)
    : null;

  const filteredEvents = useMemo(() => events, [events]);

  // Reset to page 1 when filters change
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage(1);
  }, [search, status, fromDate, toDate, view, pageSize]);


  const paginatedEvents = filteredEvents;

  const handleAddToMyEvents = async () => {
    const toAdd = events
      .filter((e) => selected.has(e.id) && !e.isSubscribe)
      .map((e) => e.id);

    const toRemove = events
      .filter((e) => !selected.has(e.id) && e.isSubscribe)
      .map((e) => e.id);

    if (toAdd.length === 0 && toRemove.length === 0) return;

    setSubmitting(true);
    try {
      await fetchWithAuth("/api/subscribe-event", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ add: toAdd, remove: toRemove }),
      });
      await loadEvents(page);
    } catch (err) {
      console.error("Failed to update subscriptions", err);
    } finally {
      setSubmitting(false);
    }
  };

  const resetFilters = () => {
    setSearch("");
    setStatus("");
    setFromDate(null);
    setToDate(null);
  };

  const hasActiveFilters = search || status || fromDate || toDate;

  const newlySelectedCount = events.filter(
    (e) => selected.has(e.id) && !e.isSubscribe,
  ).length;

  const newlyUnselectedCount = events.filter(
    (e) => !selected.has(e.id) && e.isSubscribe,
  ).length;

  const hasPendingChanges =
    newlySelectedCount > 0 || newlyUnselectedCount > 0;

  return (
    <div className="flex h-[calc(100vh-80px)] flex-col overflow-hidden">
      <div className="sticky top-0 z-20 border-b border-slate-200 bg-background/90 backdrop-blur">
        <div className="px-6 py-6 space-y-6">
          <div>
            <h1 className="text-2xl font-bold text-foreground">
              Subscribe to Events
            </h1>
            <p className="text-muted-foreground text-sm mt-0.5">
              Browse all events and add the ones you want to track to My Events
              list.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input
                placeholder="Search by name or location…"
                className="h-9 pl-10 pr-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                className="h-9 rounded-md border border-input bg-background px-3 text-sm text-gray-500"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 text-sm gap-1.5 text-gray-500"
                  onClick={() => {
                    setShowFromCalendar((v) => !v);
                    setShowToCalendar(false);
                  }}
                >
                  <CalendarCheck2 className="h-4 w-4" />
                  {fromDate
                    ? fromDate.toLocaleDateString("en-GB", {
                        day: "2-digit",
                        month: "short",
                      })
                    : "From Date"}
                </Button>
                {showFromCalendar && (
                  <div className="absolute right-0 z-20 mt-2 rounded-md border bg-white shadow-lg">
                    <Calendar
                      mode="single"
                      selected={fromDate ?? undefined}
                      onSelect={(date) => {
                        setFromDate(date ?? null);
                        setShowFromCalendar(false);
                      }}
                    />
                  </div>
                )}
              </div>

              <div className="relative">
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 text-sm gap-1.5 text-gray-500"
                  onClick={() => {
                    setShowToCalendar((v) => !v);
                    setShowFromCalendar(false);
                  }}
                >
                  <CalendarCheck2 className="h-4 w-4" />
                  {toDate
                    ? toDate.toLocaleDateString("en-GB", {
                        day: "2-digit",
                        month: "short",
                      })
                    : "To Date"}
                </Button>
                {showToCalendar && (
                  <div className="absolute right-0 z-20 mt-2 rounded-md border bg-white shadow-lg">
                    <Calendar
                      mode="single"
                      selected={toDate ?? undefined}
                      onSelect={(date) => {
                        setToDate(date ?? null);
                        setShowToCalendar(false);
                      }}
                    />
                  </div>
                )}
              </div>

              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-9 text-sm gap-1"
                  onClick={resetFilters}
                >
                  <X className="h-3.5 w-3.5" />
                  Reset
                </Button>
              )}

              <ViewToggle view={view} onChange={setView} />
            </div>
          </div>

          {!loading && (
            <p className="text-xs text-muted-foreground">
              {filteredEvents.length} event
              {filteredEvents.length !== 1 ? "s" : ""} found
            </p>
          )}
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden px-6 py-6 gap-4">
        <div className="flex-1 min-h-0 overflow-y-auto">
          {view === "list" ? (
            <div className="w-full">
              <EventsTable
                events={paginatedEvents}
                selected={selected}
                onCheck={handleCheck}
                loading={loading}
              />
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {loading ? (
                  Array.from({ length: 6 }).map((_, i) => (
                    <EventCardSkeleton key={i} />
                  ))
                ) : paginatedEvents.length === 0 ? (
                  <div className="col-span-full flex flex-col items-center gap-2 py-20 text-muted-foreground">
                    <CalendarCheck2 className="h-10 w-10 opacity-25" />
                    <p className="text-sm font-medium">No events found</p>
                    <p className="text-xs opacity-70">
                      Try adjusting your search or filters.
                    </p>
                  </div>
                ) : (
                  paginatedEvents.map((event) => (
                    <EventCard
                      key={event.id}
                      event={event}
                      isSelected={selected.has(event.id)}
                      onCheck={handleCheck}
                    />
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Fixed pagination footer */}
        {!loading && filteredEvents.length > 0 && (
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
                  totalPages={totalPages}
                  totalItems={total}
                  itemsPerPage={pageSize}
                  onPageChange={setPage}
                />
              </div>
            </div>
          </div>
        )}

        {/* Fixed action footer */}
        {!loading && (
          <div className="flex-none border-t px-6 py-4 bg-muted/20">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="text-sm text-muted-foreground">
                <span className="font-semibold text-foreground">
                  {selected.size}
                </span>{" "}
                event
                {selected.size !== 1 ? "s" : ""} tracked
                {newlySelectedCount > 0 && (
                  <span className="ml-2 text-blue-600">
                    (+{newlySelectedCount} new)
                  </span>
                )}
                {newlyUnselectedCount > 0 && (
                  <span className="ml-2 text-red-600">
                    (-{newlyUnselectedCount} removed)
                  </span>
                )}
              </div>
              <Button
                onClick={handleAddToMyEvents}
                disabled={!hasPendingChanges || submitting}
                className="px-6"
              >
                {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                {submitting ? "Saving…" : "Save Changes"}
              </Button>
            </div>
          </div>
        )}
      </div>

      <AlertDialog
        open={pendingEventId !== null}
        onOpenChange={(open) => {
          if (!open) handleCancelSubscription();
        }}
      >
        <AlertDialogContent>
          <div className="flex gap-3">
            <AlertCircle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <AlertDialogTitle className="text-base">
                {isAdding
                  ? "Confirm Event Subscription"
                  : "Confirm Unsubscribe"}
              </AlertDialogTitle>
              <AlertDialogDescription className="mt-3 text-sm">
                {isAdding ? (
                  <span className="font-medium text-foreground mb-2 break-words whitespace-normal block">
                    Are you sure you want to track{" "}
                    <span className="font-semibold break-words">
                      {pendingEvent?.name}?
                    </span>
                  </span>
                ) : (
                  <>
                    <span className="font-medium text-foreground mb-2 block">
                      Are you sure you want to untrack{" "}
                      <span className="font-semibold">
                        {pendingEvent?.name}
                      </span>
                      ?
                    </span>
                    <span className="text-xs text-muted-foreground block">
                      You can re-add this event to your tracking list anytime.
                    </span>
                  </>
                )}
              </AlertDialogDescription>
            </div>
          </div>
          <div className="mt-6 flex justify-end gap-3">
            <AlertDialogCancel onClick={handleCancelSubscription}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmSubscription}
              className={
                isAdding
                  ? "bg-blue-600 hover:bg-blue-700"
                  : "bg-red-600 hover:bg-red-700"
              }
            >
              {isAdding ? "Yes, Subscribe" : "Yes, Unsubscribe"}
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
