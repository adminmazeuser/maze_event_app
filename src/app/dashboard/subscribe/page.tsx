"use client";

import React, { useEffect, useMemo, useState } from "react";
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
import { fetchWithAuth } from "@/lib/utils";
import { CalendarCheck2, Loader2, Search, X, AlertCircle } from "lucide-react";
import { fetchEventsApiforSubscribe } from "@/lib/api";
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

const ITEMS_PER_PAGE = 10;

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

  // View & pagination
  const [view, setView] = useState<ViewMode>("list");
  const [page, setPage] = useState(1);

  useEffect(() => {
    loadEvents();
  }, []);

  const loadEvents = async () => {
    setLoading(true);
    try {
      const res = await fetchEventsApiforSubscribe({ page: 1, limit: 100 });
      const allEvents: SubscribeEvent[] = res.data;
      const currentUser = getUserFromCookie();
      const currentUserId = currentUser?.id;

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
    } catch (err) {
      console.error("Failed to fetch events", err);
      setEvents([]);
    } finally {
      setLoading(false);
    }
  };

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

  const filteredEvents = useMemo(() => {
    return events.filter((event) => {
      if (
        search &&
        !event.name.toLowerCase().includes(search.toLowerCase()) &&
        !event.location?.toLowerCase().includes(search.toLowerCase())
      ) {
        return false;
      }
      if (status && event.status !== status) return false;
      if (fromDate && new Date(event.start_date || "") < fromDate) return false;
      if (toDate && new Date(event.start_date || "") > toDate) return false;
      return true;
    });
  }, [events, search, status, fromDate, toDate]);

  // Reset to page 1 when filters change
  useEffect(() => {
    setPage(1);
  }, [search, status, fromDate, toDate, view]);

  const totalPages = Math.ceil(filteredEvents.length / ITEMS_PER_PAGE);
  const paginatedEvents = filteredEvents.slice(
    (page - 1) * ITEMS_PER_PAGE,
    page * ITEMS_PER_PAGE,
  );

  const handleAddToMyEvents = async () => {
    const newlySelected = [...selected].filter((id) => {
      const event = events.find((e) => e.id === id);
      return event && !event.isSubscribe;
    });

    if (newlySelected.length === 0) return;

    setSubmitting(true);
    try {
      for (const id of newlySelected) {
        await fetchWithAuth("/api/subscribe-event", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event_id: id }),
        });
      }
      await loadEvents();
    } catch (err) {
      console.error("Failed to subscribe", err);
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

  const newlySelectedCount = [...selected].filter((id) => {
    const event = events.find((e) => e.id === id);
    return event && !event.isSubscribe;
  }).length;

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

<<<<<<< Updated upstream
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Scrollable content area */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-6">
=======
      <div className="flex-1 flex flex-col overflow-hidden px-6 py-6 gap-4">
        <div className="flex-1 min-h-0 overflow-y-auto">
>>>>>>> Stashed changes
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
<<<<<<< Updated upstream
        </div>

        {/* Fixed pagination footer */}
        {!loading && filteredEvents.length > 0 && (
          <div className="flex-none border-t bg-muted/20 px-6 py-3">
            <EventPagination
              page={page}
              totalPages={totalPages}
              totalItems={filteredEvents.length}
              itemsPerPage={ITEMS_PER_PAGE}
              onPageChange={setPage}
            />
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
              </div>
              <Button
                onClick={handleAddToMyEvents}
                disabled={newlySelectedCount === 0 || submitting}
                className="px-6"
              >
                {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                {submitting ? "Subscribing…" : "Add to My Events"}
              </Button>
=======

         
        </div>
        {!loading && filteredEvents.length > 0 && (
            <div className="flex-none border-t bg-muted/20 px-0 py-3">
              <EventPagination
                page={page}
                totalPages={totalPages}
                totalItems={filteredEvents.length}
                itemsPerPage={ITEMS_PER_PAGE}
                onPageChange={setPage}
              />
              <div>
              </div>
            </div>
          )}
        {!loading && (
          <div className="flex-none flex items-center justify-between rounded-lg border bg-muted/30 px-5 py-3.5">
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
>>>>>>> Stashed changes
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
                  <>
<<<<<<< Updated upstream
                    <p className="font-medium text-foreground mb-2 break-words whitespace-normal">
                      Are you sure you want to track{" "}
                      <span className="font-semibold break-words">
                        {pendingEvent?.name}?
                      </span>
=======
                    <p className="font-medium text-foreground mb-2">
                      Are you sure you want to track{" "}
                      <span className="font-semibold">
                        {pendingEvent?.name}
                      </span>
                      ?
>>>>>>> Stashed changes
                    </p>
                    {/* <div className="rounded-md bg-amber-50 border border-amber-200 p-3 text-amber-800">
                      <p className="text-xs font-medium">
                        ⚠️ This action cannot be undone. Once selected, the
                        event cannot be removed from your tracking list.
                      </p>
                    </div> */}
                  </>
                ) : (
                  <>
                    <p className="font-medium text-foreground mb-2">
                      Are you sure you want to untrack{" "}
                      <span className="font-semibold">
                        {pendingEvent?.name}
                      </span>
                      ?
                    </p>
                    <p className="text-xs text-muted-foreground">
                      You can re-add this event to your tracking list anytime.
                    </p>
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
