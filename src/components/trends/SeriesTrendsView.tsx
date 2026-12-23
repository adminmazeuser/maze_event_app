"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Archive,
  ArrowLeft,
  ExternalLink,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  Unlink,
} from "lucide-react";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getTierConfig } from "@/lib/tierStyles";
import { cn, fetchWithAuth } from "@/lib/utils";
import { BackfillDialog } from "./BackfillDialog";
import { LinkEditionDialog } from "./LinkEditionDialog";
import { SeriesFormDialog } from "./SeriesFormDialog";
import { SponsorsByTierChart } from "./SponsorsByTierChart";
import {
  STATUS_META,
  STATUS_ORDER,
  StatusBadge,
  apiError,
  eventStatusColors,
  formatDelta,
  formatMoney,
} from "./trendStyles";
import type {
  SeriesTrends,
  SponsorYearEntry,
  TrendSponsor,
  TrendStatus,
  YearSummary,
} from "./types";

// ─── small pieces ────────────────────────────────────────────────────────────

function KpiTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string | number;
  sub?: string | null;
  tone?: "up" | "down" | null;
}) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">
        {value}
      </p>
      {sub && (
        <p
          className={cn(
            "mt-0.5 text-xs",
            tone === "up"
              ? "text-green-700"
              : tone === "down"
                ? "text-red-700"
                : "text-muted-foreground",
          )}
        >
          {sub}
        </p>
      )}
    </div>
  );
}

function TierPill({ entry }: { entry: SponsorYearEntry | undefined }) {
  if (!entry) return <span className="text-muted-foreground">—</span>;
  const shown = entry.canonical_tier ?? entry.tier;
  if (!shown)
    return <span className="text-sm text-muted-foreground">No tier</span>;
  const cfg = getTierConfig(shown);
  return (
    <span className="inline-flex flex-col">
      <Badge
        variant="outline"
        className={cn("w-fit font-medium", cfg.className)}
      >
        {shown}
      </Badge>
      {entry.canonical_tier &&
        entry.tier &&
        entry.tier.toLowerCase() !== entry.canonical_tier.toLowerCase() && (
          <span className="mt-0.5 text-[11px] text-muted-foreground">
            listed as {entry.tier}
          </span>
        )}
    </span>
  );
}

function SponsorCell({ s }: { s: TrendSponsor }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded border bg-white">
        {s.logo_url && !broken ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={s.logo_url}
            alt=""
            className="max-h-7 max-w-7 object-contain"
            onError={() => setBroken(true)}
          />
        ) : (
          <span className="text-xs font-semibold text-muted-foreground">
            {s.name.slice(0, 1).toUpperCase()}
          </span>
        )}
      </div>
      <div className="min-w-0">
        <p className="truncate font-medium text-foreground">{s.name}</p>
        {s.domain && (
          <p className="truncate text-xs text-muted-foreground">{s.domain}</p>
        )}
      </div>
    </div>
  );
}

// ─── view ────────────────────────────────────────────────────────────────────

export function SeriesTrendsView({ seriesId }: { seriesId: number }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<TrendStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [backfillOpen, setBackfillOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [scrapingId, setScrapingId] = useState<number | null>(null);

  const {
    data: trends,
    isLoading,
    error,
  } = useQuery<SeriesTrends>({
    queryKey: ["series-trends", seriesId],
    queryFn: async () => {
      const res = await fetchWithAuth(`/api/series/${seriesId}`);
      if (!res.ok)
        throw new Error(await apiError(res, "Failed to load sponsor trends"));
      return (await res.json()).data;
    },
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["series-trends", seriesId] });
    queryClient.invalidateQueries({ queryKey: ["series-list"] });
  };

  const yearsWithSponsors = useMemo(
    () => (trends?.years ?? []).filter((y) => y.sponsor_count > 0),
    [trends],
  );

  // Default: the latest year that can be compared, else the latest with sponsors
  const defaultYear = useMemo(() => {
    const years = trends?.years ?? [];
    return (
      [...years].reverse().find((y) => y.compared_to !== null)?.year ??
      yearsWithSponsors.at(-1)?.year ??
      years.at(-1)?.year ??
      null
    );
  }, [trends, yearsWithSponsors]);
  const year = pickedYear ?? defaultYear;
  const summary: YearSummary | undefined = trends?.years.find(
    (y) => y.year === year,
  );
  const prevYear = summary?.compared_to ?? null;

  const earliestYear = trends?.years[0]?.year ?? new Date().getFullYear();

  // Movement rows for the chosen year
  const movement = useMemo(() => {
    if (!trends || year === null) return [];
    const q = search.trim().toLowerCase();
    return trends.sponsors
      .filter((s) => s.status[year])
      .filter((s) => statusFilter === "all" || s.status[year] === statusFilter)
      .filter(
        (s) => !q || s.name.toLowerCase().includes(q) || s.domain?.includes(q),
      )
      .sort(
        (a, b) =>
          STATUS_ORDER.indexOf(a.status[year]) -
            STATUS_ORDER.indexOf(b.status[year]) ||
          a.name.localeCompare(b.name),
      );
  }, [trends, year, statusFilter, search]);

  const history = useMemo(() => {
    if (!trends) return [];
    const q = search.trim().toLowerCase();
    return trends.sponsors.filter(
      (s) => !q || s.name.toLowerCase().includes(q) || s.domain?.includes(q),
    );
  }, [trends, search]);

  // ── actions
  const scrapeEdition = async (eventId: number, name: string) => {
    setScrapingId(eventId);
    try {
      const res = await fetchWithAuth("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_id: eventId }),
      });
      if (!res.ok) throw new Error(await apiError(res, "Scrape failed"));
      const { changes } = await res.json();
      toast.success(
        `${name}: ${changes.added} added, ${changes.modified} updated`,
      );
      refresh();
    } catch (err: any) {
      toast.error(err?.message || "Scrape failed");
    } finally {
      setScrapingId(null);
    }
  };

  const unlinkEdition = async (eventId: number, name: string) => {
    const res = await fetchWithAuth(
      `/api/series/${seriesId}/editions?event_id=${eventId}`,
      { method: "DELETE" },
    );
    if (!res.ok) {
      toast.error(await apiError(res, "Failed to remove the edition"));
      return;
    }
    toast.success(`${name} removed from the series`);
    setPickedYear(null);
    refresh();
  };

  const deleteSeries = async () => {
    const res = await fetchWithAuth(`/api/series/${seriesId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      toast.error(await apiError(res, "Failed to delete the series"));
      return;
    }
    toast.success("Series deleted. Its events were kept.");
    queryClient.invalidateQueries({ queryKey: ["series-list"] });
    router.push("/dashboard/trends");
  };

  // ── render
  if (isLoading) {
    return (
      <div className="space-y-6 p-6">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-72" />
      </div>
    );
  }
  if (error || !trends) {
    return (
      <div className="space-y-4 p-6">
        <Link
          href="/dashboard/trends"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Sponsor Trends
        </Link>
        <p className="text-destructive">
          {(error as Error)?.message || "Series not found"}
        </p>
      </div>
    );
  }

  const editionYears = trends.years.map((y) => y.year);

  const counts = summary?.counts ?? null;
  const lostLabel = summary && !summary.started ? "Not confirmed" : "Lost";
  const lostValue = counts
    ? summary!.started
      ? counts.lost
      : counts.pending
    : null;

  return (
    <div className="flex h-[calc(100dvh-64px)] flex-col gap-6 overflow-y-auto p-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <Link
            href="/dashboard/trends"
            className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Sponsor Trends
          </Link>
          <h1 className="truncate text-2xl font-bold text-foreground">
            {trends.series.name}
          </h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
            <span>
              {trends.years.length}{" "}
              {trends.years.length === 1 ? "edition year" : "edition years"}
            </span>
            {trends.series.website_url && (
              <a
                href={trends.series.website_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-foreground"
              >
                {trends.series.website_url
                  .replace(/^https?:\/\//, "")
                  .replace(/\/$/, "")}
                <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="gap-2" onClick={() => setBackfillOpen(true)}>
            <Archive className="h-4 w-4" /> Add past edition
          </Button>
          <Button
            variant="outline"
            className="gap-2"
            onClick={() => setLinkOpen(true)}
          >
            <Link2 className="h-4 w-4" /> Add existing event
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setEditOpen(true)}
            aria-label="Edit series"
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Delete series">
                <Trash2 className="h-4 w-4 text-destructive" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  Delete the series &quot;{trends.series.name}&quot;?
                </AlertDialogTitle>
                <AlertDialogDescription>
                  Only the grouping is deleted. Its events and their sponsors
                  are kept and show up under &quot;Events not in a series&quot;.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={deleteSeries}>
                  Delete series
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>

      {trends.years.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card p-10 text-center">
          <p className="font-medium text-foreground">
            This series has no editions yet.
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add an existing event, or a past edition from the archive.
          </p>
        </div>
      ) : (
        <>
          {/* Year picker */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium text-foreground">Year</span>
            <Select
              value={year !== null ? String(year) : undefined}
              onValueChange={(v) => setPickedYear(Number(v))}
            >
              <SelectTrigger
                className="h-9 w-[200px]"
                aria-label="Year to show"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[...trends.years].reverse().map((y) => (
                  <SelectItem key={y.year} value={String(y.year)}>
                    {y.year}
                    {y.compared_to
                      ? ` vs ${y.compared_to}`
                      : y.sponsor_count === 0
                        ? " (no sponsors yet)"
                        : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {summary && !summary.started && summary.compared_to && (
              <span className="text-xs text-muted-foreground">
                The {summary.year} edition hasn&apos;t started; its sponsor list
                may still grow.
              </span>
            )}
          </div>

          {/* KPI tiles */}
          {summary && (
            <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
              <KpiTile
                label={`Sponsors ${summary.year}`}
                value={summary.sponsor_count}
                sub={
                  prevYear
                    ? `${formatDelta(summary.count_delta)} vs ${prevYear}`
                    : "Nothing to compare yet"
                }
                tone={
                  summary.count_delta
                    ? summary.count_delta > 0
                      ? "up"
                      : "down"
                    : null
                }
              />
              <KpiTile
                label="New"
                value={counts ? counts.new : "—"}
                sub={
                  counts?.returning ? `+ ${counts.returning} returning` : null
                }
              />
              <KpiTile
                label="Upgraded"
                value={counts ? counts.upgraded : "—"}
              />
              <KpiTile
                label="Downgraded"
                value={counts ? counts.downgraded : "—"}
                sub={
                  counts?.changed
                    ? `${counts.changed} other tier changes`
                    : null
                }
              />
              <KpiTile
                label={lostLabel}
                value={lostValue ?? "—"}
                sub={counts ? `${counts.retained} retained` : null}
              />
              <KpiTile
                label="Est. value"
                value={formatMoney(summary.estimated_value)}
                sub={
                  prevYear
                    ? `${formatDelta(summary.value_delta, true)} vs ${prevYear}`
                    : summary.unvalued_count
                      ? `${summary.unvalued_count} without a tier value`
                      : null
                }
                tone={
                  summary.value_delta
                    ? summary.value_delta > 0
                      ? "up"
                      : "down"
                    : null
                }
              />
            </div>
          )}

          {/* Chart + editions */}
          <div className="grid gap-6 xl:grid-cols-5">
            <div className="rounded-xl border bg-card p-5 shadow-sm xl:col-span-2">
              <h2 className="font-semibold text-foreground">
                Sponsors per edition, by tier
              </h2>
              <p className="mb-4 text-xs text-muted-foreground">
                Tiers come from Settings → Sponsor Tiers (rank and mapping).
              </p>
              <SponsorsByTierChart trends={trends} highlightYear={year} />
            </div>

            <div className="rounded-xl border bg-card shadow-sm xl:col-span-3">
              <div className="border-b px-5 py-4">
                <h2 className="font-semibold text-foreground">Editions</h2>
                <p className="text-xs text-muted-foreground">
                  Est. value adds up the tier values of each year&apos;s
                  sponsors.
                </p>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="font-bold">Year</TableHead>
                    <TableHead className="font-bold">Event</TableHead>
                    <TableHead className="font-bold">Status</TableHead>
                    <TableHead className="text-right font-bold">
                      Sponsors
                    </TableHead>
                    <TableHead className="text-right font-bold">
                      Est. value
                    </TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...trends.years].reverse().flatMap((y) =>
                    y.editions.map((e, i) => (
                      <TableRow
                        key={e.event_id}
                        className={cn(y.year === year && "bg-muted/40")}
                      >
                        {/* The year comes from the event's start date */}
                        <TableCell className="font-semibold tabular-nums">
                          {y.year}
                        </TableCell>
                        <TableCell>
                          <p className="font-medium text-foreground">
                            {e.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {e.start_date} — {e.end_date}
                          </p>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={eventStatusColors[e.status]}
                          >
                            {e.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {e.sponsor_count}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {i === 0 ? formatMoney(y.estimated_value) : ""}
                        </TableCell>
                        <TableCell>
                          <div className="flex justify-end gap-1">
                            {e.sponsors_portal_link && (
                              <Button
                                asChild
                                variant="ghost"
                                size="icon"
                                aria-label="Open sponsor page"
                              >
                                <a
                                  href={e.sponsors_portal_link}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <ExternalLink className="h-4 w-4" />
                                </a>
                              </Button>
                            )}
                            {e.sponsors_portal_link && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  scrapeEdition(e.event_id, e.name)
                                }
                                disabled={scrapingId !== null}
                                aria-label={`Scrape sponsors of ${e.name}`}
                                title="Scrape sponsors"
                              >
                                {scrapingId === e.event_id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <RefreshCw className="h-4 w-4" />
                                )}
                              </Button>
                            )}
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  aria-label={`Remove ${e.name} from series`}
                                  title="Remove from series"
                                >
                                  <Unlink className="h-4 w-4" />
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>
                                    Remove &quot;{e.name}&quot; from this
                                    series?
                                  </AlertDialogTitle>
                                  <AlertDialogDescription>
                                    The event and its sponsors are kept; it just
                                    stops counting in these trends.
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                                  <AlertDialogAction
                                    onClick={() =>
                                      unlinkEdition(e.event_id, e.name)
                                    }
                                  >
                                    Remove
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </div>
                        </TableCell>
                      </TableRow>
                    )),
                  )}
                </TableBody>
              </Table>
            </div>
          </div>

          {/* Sponsors */}
          <div className="rounded-xl border bg-card shadow-sm">
            <Tabs defaultValue="movement">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
                <TabsList>
                  <TabsTrigger value="movement">
                    Movement{year ? ` ${year}` : ""}
                  </TabsTrigger>
                  <TabsTrigger value="history">History</TabsTrigger>
                </TabsList>
                <div className="relative w-full max-w-xs">
                  <Search
                    className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground"
                    aria-hidden
                  />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search sponsors"
                    className="pl-8"
                    aria-label="Search sponsors"
                  />
                </div>
              </div>

              <TabsContent value="movement" className="m-0">
                {!summary?.counts ? (
                  <div className="p-8 text-center">
                    <p className="font-medium text-foreground">
                      {yearsWithSponsors.length === 0
                        ? "No edition has sponsors yet."
                        : `Only ${yearsWithSponsors.map((y) => y.year).join(", ")} has sponsors, so there's nothing to compare yet.`}
                    </p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Add the {earliestYear - 1} edition from the archive to see
                      new, upgraded and lost sponsors.
                    </p>
                    <Button
                      className="mt-4 gap-2"
                      onClick={() => setBackfillOpen(true)}
                    >
                      <Archive className="h-4 w-4" /> Add {earliestYear - 1}{" "}
                      edition
                    </Button>
                  </div>
                ) : (
                  <>
                    <div
                      className="flex flex-wrap gap-2 px-5 py-3"
                      role="group"
                      aria-label="Filter by change"
                    >
                      <Button
                        size="sm"
                        variant={statusFilter === "all" ? "default" : "outline"}
                        className="h-7"
                        onClick={() => setStatusFilter("all")}
                      >
                        All
                      </Button>
                      {STATUS_ORDER.filter((s) => summary.counts![s] > 0).map(
                        (s) => {
                          const Icon = STATUS_META[s].icon;
                          return (
                            <Button
                              key={s}
                              size="sm"
                              variant={
                                statusFilter === s ? "default" : "outline"
                              }
                              className="h-7 gap-1"
                              onClick={() => setStatusFilter(s)}
                              title={STATUS_META[s].hint}
                            >
                              <Icon className="h-3 w-3" aria-hidden />
                              {STATUS_META[s].label}
                              <span className="tabular-nums opacity-70">
                                {summary.counts![s]}
                              </span>
                            </Button>
                          );
                        },
                      )}
                    </div>
                    <div className="max-h-[560px] overflow-y-auto border-t">
                      <Table>
                        <TableHeader className="sticky top-0 z-10 bg-background">
                          <TableRow>
                            <TableHead className="font-bold">Sponsor</TableHead>
                            <TableHead className="font-bold">
                              {prevYear} tier
                            </TableHead>
                            <TableHead className="font-bold">
                              {year} tier
                            </TableHead>
                            <TableHead className="font-bold">Change</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {movement.length === 0 ? (
                            <TableRow>
                              <TableCell
                                colSpan={4}
                                className="py-8 text-center text-muted-foreground"
                              >
                                No sponsors match.
                              </TableCell>
                            </TableRow>
                          ) : (
                            movement.map((s) => (
                              <TableRow key={s.key}>
                                <TableCell className="max-w-[320px]">
                                  <SponsorCell s={s} />
                                </TableCell>
                                <TableCell>
                                  <TierPill
                                    entry={
                                      prevYear ? s.years[prevYear] : undefined
                                    }
                                  />
                                </TableCell>
                                <TableCell>
                                  <TierPill
                                    entry={year ? s.years[year] : undefined}
                                  />
                                </TableCell>
                                <TableCell>
                                  <StatusBadge status={s.status[year!]} />
                                </TableCell>
                              </TableRow>
                            ))
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </>
                )}
              </TabsContent>

              <TabsContent value="history" className="m-0">
                <div className="max-h-[600px] overflow-auto">
                  <Table>
                    <TableHeader className="sticky top-0 z-10 bg-background">
                      <TableRow>
                        <TableHead className="font-bold">Sponsor</TableHead>
                        {editionYears.map((y) => (
                          <TableHead
                            key={y}
                            className={cn(
                              "font-bold",
                              y === year && "text-foreground",
                            )}
                          >
                            {y}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {history.length === 0 ? (
                        <TableRow>
                          <TableCell
                            colSpan={editionYears.length + 1}
                            className="py-8 text-center text-muted-foreground"
                          >
                            No sponsors match.
                          </TableCell>
                        </TableRow>
                      ) : (
                        history.map((s) => (
                          <TableRow key={s.key}>
                            <TableCell className="max-w-[320px]">
                              <SponsorCell s={s} />
                            </TableCell>
                            {editionYears.map((y) => (
                              <TableCell
                                key={y}
                                className={cn(y === year && "bg-muted/30")}
                              >
                                <div className="flex flex-col items-start gap-1">
                                  <TierPill entry={s.years[y]} />
                                  {s.status[y] &&
                                    s.status[y] !== "retained" && (
                                      <StatusBadge
                                        status={s.status[y]}
                                        className="text-[10px]"
                                      />
                                    )}
                                </div>
                              </TableCell>
                            ))}
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>
            </Tabs>
          </div>
        </>
      )}

      <BackfillDialog
        open={backfillOpen}
        onOpenChange={setBackfillOpen}
        seriesId={seriesId}
        seriesName={trends.series.name}
        defaultYear={earliestYear - 1}
        onCreated={() => {
          setPickedYear(null);
          refresh();
        }}
      />
      <LinkEditionDialog
        open={linkOpen}
        onOpenChange={setLinkOpen}
        seriesId={seriesId}
        onLinked={() => {
          setPickedYear(null);
          refresh();
        }}
      />
      <SeriesFormDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        series={trends.series}
        onSaved={() => refresh()}
      />
    </div>
  );
}
