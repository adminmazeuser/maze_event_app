"use client";

import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CalendarDays, Info, Sparkles } from "lucide-react";
import { fetchWithAuth, parseDbTimestamp } from "@/lib/utils";
import { EventPagination } from "@/components/events/EventPagination";
import { EventsMultiSelect } from "@/components/events/EventsMultiSelect";
import { getTierConfig } from "@/lib/tierStyles";
import { useEventFilters } from "@/hooks/useEventFilters";
import { useRef } from "react";
import { eventsApiUrl } from "@/lib/eventsApi";

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100];
const DEFAULT_PAGE_SIZE = PAGE_SIZE_OPTIONS[0];

interface SponsorEvent {
  id: string;
  name: string;
  description?: string;
  start_date?: string;
  end_date?: string;
  location?: string;
  status: string;
}

interface Sponsor {
  id: number;
  name: string;
  logo_url: string;
  tier: string;
  website_url?: string;
  changed: boolean;
  created_at: string;
  updated_at: string;
  event: SponsorEvent;
}

interface EventsApiResponse {
  data: Sponsor[];
  pagination: {
    total: number;
    totalPages: number;
    page: number;
    limit: number;
  };
}

const TIER_OPTIONS = [
  { value: "all", label: "All Tiers" },
  { value: "Gold", label: "Gold" },
  { value: "Silver", label: "Silver" },
  { value: "Bronze", label: "Bronze" },
];

const CHANGED_OPTIONS = [
  { value: "all", label: "All Status" },
  { value: "true", label: "Changed" },
  { value: "false", label: "Unchanged" },
];

export function SubscriberEventsView() {
  const {
    filters,
    searchDraft,
    setSearchDraft,
    setTier,
    setChanged,
    setIncludePast,
    setEventIds,
    setStartDate,
    setEndDate,
    page,
    limit,
    setPage,
    setLimit,
    queryString,
  } = useEventFilters({ defaultLimit: DEFAULT_PAGE_SIZE });

  const fromDateRef = useRef<HTMLInputElement>(null);
  const toDateRef = useRef<HTMLInputElement>(null);

  const { data, isLoading, isFetching } = useQuery<EventsApiResponse>({
    queryKey: ["subscriber-events", queryString],
    queryFn: async () => {
      const res = await fetchWithAuth(eventsApiUrl("subscriber", queryString));
      if (!res.ok) throw new Error("Failed to fetch events");
      return res.json();
    },
    placeholderData: (prev) => prev,
  });

  const sponsors: Sponsor[] = data?.data ?? [];
  const totalItems = data?.pagination?.total ?? 0;
  const totalPages = data?.pagination?.totalPages ?? 0;
  // Show the loader on the first load AND on any refetch (page/filter/search change),
  // since placeholderData keeps isLoading false while a new page is being fetched.
  const loading = isLoading || isFetching;

  return (
    <div className="flex flex-col h-[calc(100dvh-64px)] p-6 space-y-5 overflow-y-auto">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">My Events</h1>
          <p className="text-muted-foreground text-sm mt-0.5">
            Event data for the events you&apos;re subscribed to.
          </p>
        </div>

        <Button asChild size="sm" className="shrink-0">
          <Link href="/dashboard/subscribe">Browse &amp; Subscribe</Link>
        </Button>
      </div>

      {/* Filter panel */}
      <div className="rounded-lg border bg-card p-4 space-y-3">
     <div className="flex items-center justify-between gap-3">
  <p className="text-sm font-bold text-foreground whitespace-nowrap">
    Filter by Events
  </p>

  <div className="flex flex-wrap items-center justify-end gap-2">
    <EventsMultiSelect
      selectedIds={filters.eventIds}
      onChange={setEventIds}
      includePast={filters.includePast}
    />

    <select
      className="h-9 rounded-md border border-input bg-background px-3 text-sm"
      value={filters.tier || "all"}
      onChange={(e) =>
        setTier(e.target.value === "all" ? "" : e.target.value)
      }
    >
      {TIER_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>

    <select
      className="h-9 rounded-md border border-input bg-background px-3 text-sm"
      value={filters.changed || "all"}
      onChange={(e) =>
        setChanged(e.target.value === "all" ? "" : e.target.value)
      }
    >
      {CHANGED_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  </div>
</div>

        <Input
          placeholder="Search sponsor name..."
          value={searchDraft}
          onChange={(e) => setSearchDraft(e.target.value)}
          className="h-9 w-full"
        />

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <div className="flex items-center gap-2">
            <Switch
              id="include-past"
              checked={filters.includePast}
              onCheckedChange={setIncludePast}
            />
            <Label
              htmlFor="include-past"
              className="text-sm font-bold cursor-pointer select-none"
            >
              Include past events
            </Label>
          </div>

          {filters.includePast && (
            <div className="flex items-center gap-2">
              {/* From date */}
              <div className="relative">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => {
                    if (fromDateRef.current?.showPicker) {
                      fromDateRef.current.showPicker();
                    } else {
                      fromDateRef.current?.focus();
                    }
                  }}
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  {filters.startDate || "From date"}
                </Button>
                <input
                  ref={fromDateRef}
                  type="date"
                  value={filters.startDate}
                  max={filters.endDate || undefined}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="absolute inset-0 z-10 opacity-0 cursor-pointer w-full"
                  title="From date"
                />
              </div>

              <span className="text-sm text-muted-foreground">to</span>

              {/* To date */}
              <div className="relative">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  onClick={() => {
                    if (toDateRef.current?.showPicker) {
                      toDateRef.current.showPicker();
                    } else {
                      toDateRef.current?.focus();
                    }
                  }}
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  {filters.endDate || "To date"}
                </Button>
                <input
                  ref={toDateRef}
                  type="date"
                  value={filters.endDate}
                  min={filters.startDate || undefined}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="absolute inset-0 z-10 opacity-0 cursor-pointer w-full"
                  title="To date"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 min-h-0 rounded-lg border overflow-hidden bg-card flex flex-col">
        <div className="flex-1 min-h-0 overflow-y-auto">
          <Table containerClassName="overflow-visible" className="min-w-full table-fixed">
            <TableHeader className="sticky top-0 z-20 bg-background border-b">
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="font-semibold text-foreground">
                  Sponsors
                </TableHead>
                <TableHead className="font-semibold text-foreground">
                  Event
                </TableHead>
                <TableHead className="font-semibold text-foreground">
                  Tier
                </TableHead>
                <TableHead className="font-semibold text-foreground">
                  Last Updated
                </TableHead>
                <TableHead className="font-semibold text-foreground">
                  Status
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: limit }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell>
                      <div className="flex items-center gap-2.5">
                        <Skeleton className="h-8 w-8 rounded shrink-0" />
                        <Skeleton className="h-4 w-40" />
                      </div>
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-32" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-24" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-4 w-28" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-6 w-20" />
                    </TableCell>
                  </TableRow>
                ))
              ) : sponsors.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-16 text-center">
                    <div className="flex flex-col items-center gap-2 text-muted-foreground">
                      <Sparkles className="h-8 w-8 opacity-20" />
                      <p className="text-sm font-medium">
                        No sponsors match your filters.
                      </p>
                      <p className="text-xs opacity-70">
                        Adjust your filters or subscribe to more events.
                      </p>
                    </div>
                  </TableCell>
                </TableRow>
              ) : (
                sponsors.map((sponsor, index) => {
                  const tierConfig = sponsor.tier
                    ? getTierConfig(sponsor.tier)
                    : null;
                  return (
                    <TableRow
                      // Events without sponsors come back with an empty id,
                      // so fall back to the row position for those.
                      key={sponsor.id ? `sponsor-${sponsor.id}` : `no-sponsor-${index}`}
                      className="hover:bg-muted/20 transition-colors"
                    >
                      <TableCell className="font-medium text-sm">
                        <div className="flex items-center gap-2.5">
                          {sponsor.logo_url ? (
                            <Image
                              src={sponsor.logo_url}
                              alt={sponsor.name}
                              width={32}
                              height={32}
                              className="h-8 w-8 object-contain rounded"
                              unoptimized
                            />
                          ) : (
                            <div className="h-8 w-8 rounded bg-muted flex items-center justify-center text-xs font-semibold text-muted-foreground">
                              {sponsor.name.charAt(0)}
                            </div>
                          )}
                          <span>{sponsor.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {sponsor?.event?.name}
                      </TableCell>
                      <TableCell className="text-sm">
                        {tierConfig ? (
                          <Badge
                            className={`border font-medium ${tierConfig.className}`}
                          >
                            {tierConfig.label}
                          </Badge>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {sponsor.updated_at
                          ? parseDbTimestamp(sponsor.updated_at).toLocaleDateString()
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant="outline"
                          className={`flex w-fit items-center gap-1 border-0 text-white ${
                            sponsor.changed
                              ? "bg-red-500 hover:bg-red-500"
                              : "bg-green-500 hover:bg-green-500"
                          }`}
                        >
                          <Info className="h-3.5 w-3.5 text-white" />
                          {sponsor.changed ? "Changed" : "Unchanged"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        <div className="border-t px-4 py-3 bg-muted/20">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">
                Rows per page
              </span>
              <Select
                value={String(limit)}
                onValueChange={(value) => setLimit(Number(value))}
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
                totalPages={Math.max(totalPages, 1)}
                totalItems={totalItems}
                itemsPerPage={limit}
                onPageChange={setPage}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
