"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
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
import { CalendarDays, Sparkles, Info } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchWithAuth } from "@/lib/utils";
import { EventPagination } from "@/components/events/EventPagination";
import { getTierConfig } from "@/lib/tierStyles";
import Link from "next/link";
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

export function SubscriberEventsView() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [loading, setLoading] = useState(true);

  const [pagination, setPagination] = useState({
    total: 0,
    totalPages: 0,
  });

  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [includePast, setIncludePast] = useState(true);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);

  const page = Number(searchParams.get("page") || 1);
  const tier = searchParams.get("tier") || "";
  const changed = searchParams.get("changed") || "";

  useEffect(() => {
    const loadData = async () => {
      setLoading(true);
      try {
        const query = new URLSearchParams(searchParams);
        query.set("role", "subscriber");
        query.set("limit", String(pageSize));

        const res = await fetchWithAuth(`/api/events?${query.toString()}`);

        const data = await res.json();
        const sponsorsData: Sponsor[] = data.data || [];
        const total: number = data.pagination?.total ?? 0;
        const totalPages: number = data.pagination?.totalPages ?? 0;

        setSponsors(sponsorsData);
        setPagination({ total, totalPages });
      } catch (err) {
        console.error("Failed to load subscriber sponsors", err);
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [searchParams, pageSize]);

  const handlePageSizeChange = (size: number) => {
    setPageSize(size);
    const params = new URLSearchParams(searchParams);
    params.set("page", "1");
    router.push(`${pathname}?${params.toString()}`);
  };

  const updateFilters = (key: string, value: string) => {
    const params = new URLSearchParams(searchParams);

    if (value && value !== "all") {
      params.set(key, value);
    } else {
      params.delete(key);
    }

    params.set("page", "1");

    router.push(`${pathname}?${params.toString()}`);
  };

  const handlePageChange = (newPage: number) => {
    const params = new URLSearchParams(searchParams);
    params.set("page", String(newPage));
    router.push(`${pathname}?${params.toString()}`);
  };

  const filteredSponsors = useMemo(() => {
    return sponsors.filter((sponsor) => {
      const evt = sponsor.event;
      if (!includePast && evt.status === "Completed") return false;
      if (statusFilter && evt.status !== statusFilter) return false;
      if (
        search &&
        !(
          sponsor.name.toLowerCase().includes(search.toLowerCase()) ||
          evt.name.toLowerCase().includes(search.toLowerCase()) ||
          (evt.location?.toLowerCase().includes(search.toLowerCase()) ?? false)
        )
      )
        return false;
      if (fromDate && evt.start_date && evt.start_date < fromDate) return false;
      if (toDate && evt.end_date && evt.end_date > toDate) return false;
      return true;
    });
  }, [sponsors, includePast, statusFilter, search, fromDate, toDate]);

  return (
    <div className="flex flex-col p-6 space-y-5">
      <div className="space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between">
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
          <p className="text-sm font-bold text-foreground">Filter by Events</p>

          <div className="flex flex-wrap gap-2">
            <select
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Events</option>
              <option value="Active">Active</option>
              <option value="Upcoming">Upcoming</option>
              <option value="Completed">Completed</option>
            </select>
            <select
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              value={tier}
              onChange={(e) => updateFilters("tier", e.target.value)}
            >
              <option value="all">All Tiers</option>
              <option value="Platinum">Platinum</option>
              <option value="Gold">Gold</option>
              <option value="Silver">Silver</option>
              <option value="Bronze">Bronze</option>
            </select>
            <select
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              value={changed}
              onChange={(e) => updateFilters("changed", e.target.value)}
            >
              <option value="all">All Status</option>
              <option value="true">Changed</option>
              <option value="false">Unchanged</option>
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
      </div>

      <div className="rounded-lg border overflow-hidden bg-card">
        <div className="max-h-[50vh] min-h-[20vh] overflow-y-auto">
          <div className="overflow-x-auto min-w-full">
            <Table
              className="min-w-full table-fixed"
              containerClassName="overflow-visible"
            >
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
                  Array.from({ length: pageSize }).map((_, i) => (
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
                ) : filteredSponsors.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-16 text-center">
                      <div className="flex flex-col items-center gap-2 text-muted-foreground">
                        <Sparkles className="h-8 w-8 opacity-20" />
                        <p className="text-sm font-medium">No sponsors found</p>
                        <p className="text-xs opacity-70">
                          Adjust your filters or subscribe to more events.
                        </p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredSponsors.map((sponsor) => (
                    <TableRow
                      key={sponsor.id}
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
                        {sponsor.event.name}
                      </TableCell>
                      <TableCell className="text-sm">
                        {sponsor.tier
                          ? (() => {
                              const tierConfig = getTierConfig(sponsor.tier);

                              return (
                                <Badge
                                  className={`border font-medium ${tierConfig.className}`}
                                >
                                  {tierConfig.label}
                                </Badge>
                              );
                            })()
                          : "—"}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {sponsor.updated_at
                          ? new Date(sponsor.updated_at).toLocaleDateString()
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
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>

        <div className="border-t px-4 py-3 bg-muted/20">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">
                Rows per page
              </span>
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
                page={page}
                totalPages={Math.max(pagination.totalPages, 1)}
                totalItems={pagination.total}
                itemsPerPage={pageSize}
                onPageChange={handlePageChange}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
