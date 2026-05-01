"use client";

import React, { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calendar } from "@/components/ui/calendar";
import { cn, fetchWithAuth } from "@/lib/utils";
import {
  Loader2,
  CalendarCheck2,
  Search,
  LayoutGrid,
  List,
} from "lucide-react";

interface Event {
  id: string | number;
  name: string;
  description: string;
  start_date?: string;
  location: string;
  status: "Active" | "Upcoming" | "Completed" | string;
  isSubscribe?: boolean;
}

const statusOptions = [
  { label: "All Statuses", value: "" },
  { label: "Active", value: "Active" },
  { label: "Upcoming", value: "Upcoming" },
  { label: "Completed", value: "Completed" },
];

export default function SubscribePage() {
  const [events, setEvents] = useState<Event[]>([]);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [fromDate, setFromDate] = useState<Date | null>(null);
  const [toDate, setToDate] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [showFromCalendar, setShowFromCalendar] = useState(false);
  const [showToCalendar, setShowToCalendar] = useState(false);

  useEffect(() => {
    fetchEvents();
  }, []);

  const fetchEvents = async () => {
    setLoading(true);
    try {
      const res = await fetchWithAuth("/api/events?limit=100");
      const data = await res.json();
      // Simulate isSubscribe for demo; replace with real logic
      const userEvents = (data.data || []).map((e: any, i: number) => ({
        ...e,
        isSubscribe: Boolean(e.isSubscribe), // Replace with real user subscription info
      }));
      setEvents(userEvents);
      setSelected(
        new Set(
          userEvents.filter((e: any) => e.isSubscribe).map((e: any) => e.id),
        ),
      );
    } catch (e) {
      setEvents([]);
    } finally {
      setLoading(false);
    }
  };

  const handleCheck = (id: string | number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const filteredEvents = events.filter((event) => {
    const matchesSearch =
      event.name.toLowerCase().includes(search.toLowerCase()) ||
      event.location?.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = status ? event.status === status : true;
    const matchesFrom = fromDate
      ? new Date(event.start_date || "") >= fromDate
      : true;
    const matchesTo = toDate
      ? new Date(event.start_date || "") <= toDate
      : true;
    return matchesSearch && matchesStatus && matchesFrom && matchesTo;
  });

  const handleAddToMyEvents = async () => {
    // Call subscribe API for each newly checked event
    for (const id of selected) {
      const event = events.find((e) => e.id === id);
      if (event && !event.isSubscribe) {
        await fetchWithAuth("/api/subscribe-event", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ event_id: id }),
        });
      }
    }
    fetchEvents();
  };

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold mb-1">Subscribe to Events</h1>
      <p className="text-muted-foreground mb-4">
        Browse all events and add the ones you want to track to your My Events
        list.
      </p>
      <div className="bg-yellow-50 border border-yellow-200 text-yellow-800 rounded p-3 mb-6 flex items-center">
        <span className="font-semibold mr-2">Important:</span>
        Once you subscribe to an event, it cannot be removed from your tracking
        list. Please choose carefully.
      </div>
   <div className="flex flex-wrap items-center justify-between gap-4 mb-6">

  {/* Left Section */}
  <div className="relative w-72">
    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />

    <Input
      placeholder="Search events by name or location..."
      className="h-10 pl-10"
      value={search}
      onChange={(e) => setSearch(e.target.value)}
    />
  </div>

  {/* Right Section */}
  <div className="flex flex-wrap items-center justify-end gap-3">

    {/* Status Filter */}
    <select
      className="h-10 border rounded-md px-3 text-sm bg-background"
      value={status}
      onChange={(e) => setStatus(e.target.value)}
    >
      {statusOptions.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>

    {/* From Date */}
    <div className="relative">
      <Button
        type="button"
        variant="outline"
        className="h-10 text-sm"
        onClick={() => setShowFromCalendar((v) => !v)}
      >
        <CalendarCheck2 className="h-4 w-4" />
        From date
      </Button>

      {showFromCalendar && (
        <div className="absolute right-0 z-10 mt-2 rounded-md border bg-white shadow-lg">
          <Calendar
            mode="single"
            selected={fromDate}
            onSelect={(date) => {
              setFromDate(date);
              setShowFromCalendar(false);
            }}
          />
        </div>
      )}
    </div>

    {/* To Date */}
    <div className="relative">
      <Button
        type="button"
        variant="outline"
        className="h-10 text-sm"
        onClick={() => setShowToCalendar((v) => !v)}
      >
        <CalendarCheck2 className="h-4 w-4" />
        To date
      </Button>

      {showToCalendar && (
        <div className="absolute right-0 z-10 mt-2 rounded-md border bg-white shadow-lg">
          <Calendar
            mode="single"
            selected={toDate}
            onSelect={(date) => {
              setToDate(date);
              setShowToCalendar(false);
            }}
          />
        </div>
      )}
    </div>

    {/* Reset Filters */}
    <Button
      type="button"
      variant="outline"
      className="h-10 text-sm"
      onClick={() => {
        setSearch("");
        setStatus("");
        setFromDate(null);
        setToDate(null);
      }}
    >
      Reset Filters
    </Button>

    {/* View Toggle */}
    <div className="flex h-10 items-center overflow-hidden rounded-md border">

      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-10 w-10 rounded-none border-r"
      >
        <LayoutGrid className="h-4 w-4" />
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-10 w-10 rounded-none"
      >
        <List className="h-4 w-4" />
      </Button>

    </div>

  </div>
</div>
      {loading ? (
        <div className="flex justify-center items-center min-h-[200px]">
          <Loader2 className="animate-spin h-8 w-8 text-muted-foreground" />
        </div>
      ) : (
        <>
          <div className="grid md:grid-cols-2 gap-4 mb-6">
            {filteredEvents.map((event) => (
              <Card
                key={event.id}
                className={cn(
                  "flex flex-col border-2",
                  selected.has(event.id)
                    ? "border-blue-500 bg-blue-50"
                    : "border-gray-200 bg-white",
                )}
              >
                <CardContent className="flex flex-col gap-2 p-4">
                  <div className="flex items-center gap-2 mb-1">
                    <Checkbox
                      checked={selected.has(event.id)}
                      disabled={!!event.isSubscribe}
                      onCheckedChange={() => handleCheck(event.id)}
                    />
                    <span className="font-semibold text-base">
                      {event.name}
                    </span>
                    {event.status === "Upcoming" && (
                      <Badge variant="secondary" className="ml-2">
                        Upcoming
                      </Badge>
                    )}
                    {event.status === "Completed" && (
                      <Badge variant="outline" className="ml-2">
                        Past
                      </Badge>
                    )}
                  </div>
                  <div className="text-sm text-muted-foreground mb-1">
                    {event.description}
                  </div>
                  <div className="flex items-center gap-4 text-xs text-muted-foreground">
                    <span>
                      <i className="lucide lucide-calendar mr-1" />
                      {event.start_date
                        ? new Date(event.start_date).toLocaleDateString()
                        : "-"}
                    </span>
                    <span>
                      <i className="lucide lucide-map-pin mr-1" />
                      {event.location}
                    </span>
                  </div>
                  {event.isSubscribe && (
                    <span className="ml-auto text-xs text-gray-500 flex items-center gap-1">
                      <i className="lucide lucide-lock" />
                    </span>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
          <div className="flex items-center justify-between bg-gray-50 border rounded p-4 mb-4">
            <span className="font-semibold">
              {selected.size} events tracked
            </span>
            <Button
              type="button"
              className="text-base px-6"
              onClick={handleAddToMyEvents}
              disabled={selected.size === 0}
            >
              Add to My Events
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
