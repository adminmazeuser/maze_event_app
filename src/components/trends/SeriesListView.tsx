"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChevronRight,
  FolderPlus,
  Plus,
  Search,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn, fetchWithAuth } from "@/lib/utils";
import { SeriesFormDialog } from "./SeriesFormDialog";
import { apiError } from "./trendStyles";
import type { SeriesEditionRow, SeriesListResponse } from "./types";

/** Sponsor rows per year (several events in one year are added up) */
function yearTotals(editions: SeriesEditionRow[]) {
  const byYear = new Map<number, number>();
  for (const e of editions)
    byYear.set(e.year, (byYear.get(e.year) ?? 0) + e.sponsor_count);
  return [...byYear.entries()].sort((a, b) => a[0] - b[0]);
}

export function SeriesListView() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [unassignedSearch, setUnassignedSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createFrom, setCreateFrom] = useState<SeriesEditionRow | null>(null);

  const { data, isLoading, error } = useQuery<SeriesListResponse>({
    queryKey: ["series-list"],
    queryFn: async () => {
      const res = await fetchWithAuth("/api/series");
      if (!res.ok)
        throw new Error(await apiError(res, "Failed to load series"));
      return res.json();
    },
  });

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["series-list"] });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.data ?? []).filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.editions.some((e) => e.name.toLowerCase().includes(q)),
    );
  }, [data, search]);

  // "Events not in a series" has its own search: matches the name or the year.
  const unassignedRows = useMemo(() => {
    const q = unassignedSearch.trim().toLowerCase();
    return (data?.unassigned ?? []).filter(
      (e) =>
        !q || e.name.toLowerCase().includes(q) || String(e.year).includes(q),
    );
  }, [data, unassignedSearch]);

  const multiYear = rows.filter(
    (s) => new Set(s.editions.map((e) => e.year)).size > 1,
  ).length;

  const addToSeries = async (event: SeriesEditionRow, seriesId: string) => {
    const res = await fetchWithAuth(`/api/series/${seriesId}/editions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event_id: event.id }),
    });
    if (!res.ok) {
      toast.error(await apiError(res, "Failed to add the event"));
      return;
    }
    toast.success(`${event.name} added`);
    refresh();
  };

  return (
    <div className="flex h-[calc(100dvh-64px)] flex-col gap-6 overflow-y-auto p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Sponsor Trends</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Each series groups the yearly editions of one event, so you can see
            new, upgraded and lost sponsors year over year.
          </p>
        </div>
        <Button
          className="gap-2"
          onClick={() => {
            setCreateFrom(null);
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" /> New series
        </Button>
      </div>

      <div className="rounded-xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div>
            <h2 className="font-semibold text-foreground">Series</h2>
            {data && (
              <p className="text-xs text-muted-foreground">
                {data.data.length} series · {multiYear} with more than one year
                to compare
              </p>
            )}
          </div>
          <div className="relative w-full max-w-xs">
            <Search
              className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search series or events"
              className="pl-8"
              aria-label="Search series"
            />
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="font-bold">Series</TableHead>
              <TableHead className="font-bold">Editions (sponsors)</TableHead>
              <TableHead className="font-bold">Latest vs previous</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell>
                    <Skeleton className="h-4 w-40" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-6 w-48" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-24" />
                  </TableCell>
                  <TableCell />
                </TableRow>
              ))
            ) : error ? (
              <TableRow>
                <TableCell
                  colSpan={4}
                  className="py-8 text-center text-destructive"
                >
                  {(error as Error).message}
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={4}
                  className="py-8 text-center text-muted-foreground"
                >
                  {search
                    ? "No series match your search."
                    : "No series yet. Create one to start tracking trends."}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((s) => {
                const totals = yearTotals(s.editions);
                const last = totals.at(-1);
                const prev =
                  totals.length > 1 ? totals[totals.length - 2] : null;
                const delta = last && prev ? last[1] - prev[1] : null;
                return (
                  <TableRow key={s.id} className="group">
                    <TableCell className="font-semibold">
                      <Link
                        href={`/dashboard/trends/${s.id}`}
                        className="hover:underline"
                      >
                        {s.name}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {totals.length === 0 ? (
                          <span className="text-sm text-muted-foreground">
                            No editions
                          </span>
                        ) : (
                          totals.map(([year, count]) => (
                            <Badge
                              key={year}
                              variant="outline"
                              className="gap-1 font-normal"
                            >
                              <span className="font-semibold">{year}</span>
                              <span className="text-muted-foreground">
                                · {count}
                              </span>
                            </Badge>
                          ))
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {delta === null ? (
                        <span className="text-muted-foreground">
                          One year only
                        </span>
                      ) : (
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 font-medium",
                            delta > 0
                              ? "text-green-700"
                              : delta < 0
                                ? "text-red-700"
                                : "text-muted-foreground",
                          )}
                        >
                          {delta > 0 ? (
                            <TrendingUp className="h-4 w-4" aria-hidden />
                          ) : delta < 0 ? (
                            <TrendingDown className="h-4 w-4" aria-hidden />
                          ) : null}
                          {delta > 0
                            ? `+${delta}`
                            : delta === 0
                              ? "no change"
                              : `−${Math.abs(delta)}`}{" "}
                          sponsors
                          <span className="font-normal text-muted-foreground">
                            {" "}
                            ({prev![0]} → {last![0]})
                          </span>
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      <Button
                        asChild
                        variant="ghost"
                        size="icon"
                        aria-label={`Open ${s.name}`}
                      >
                        <Link href={`/dashboard/trends/${s.id}`}>
                          <ChevronRight className="h-4 w-4" />
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {data && data.unassigned.length > 0 && (
        <div className="rounded-xl border bg-card shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
            <div>
              <h2 className="font-semibold text-foreground">
                Events not in a series
              </h2>
              <p className="text-xs text-muted-foreground">
                {unassignedSearch.trim()
                  ? `${unassignedRows.length} of ${data.unassigned.length} events · `
                  : `${data.unassigned.length} events · `}
                Add each to a series, or start a new series from it.
              </p>
            </div>
            <div className="relative w-full max-w-xs">
              <Search
                className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={unassignedSearch}
                onChange={(e) => setUnassignedSearch(e.target.value)}
                placeholder="Search events by name or year"
                className="pl-8"
                aria-label="Search events not in a series"
              />
            </div>
          </div>
          <Table>
            <TableBody>
              {unassignedRows.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="py-8 text-center text-muted-foreground"
                  >
                    No events match your search.
                  </TableCell>
                </TableRow>
              )}
              {unassignedRows.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="font-medium">{e.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {e.year} · {e.sponsor_count} sponsors
                  </TableCell>
                  <TableCell className="w-[260px]">
                    <Select onValueChange={(v) => addToSeries(e, v)}>
                      <SelectTrigger
                        className="h-8"
                        aria-label={`Add ${e.name} to a series`}
                      >
                        <SelectValue placeholder="Add to series…" />
                      </SelectTrigger>
                      <SelectContent className="max-h-72">
                        {(data.data ?? []).map((s) => (
                          <SelectItem key={s.id} value={String(s.id)}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="w-[150px] text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => {
                        setCreateFrom(e);
                        setCreateOpen(true);
                      }}
                    >
                      <FolderPlus className="h-3.5 w-3.5" /> New series
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <SeriesFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        initialEventIds={createFrom ? [createFrom.id] : []}
        initialName={
          createFrom
            ? createFrom.name
                .replace(/\b(19|20)\d{2}\b/g, "")
                .replace(/\s+/g, " ")
                .trim()
            : ""
        }
        onSaved={() => refresh()}
      />
    </div>
  );
}
