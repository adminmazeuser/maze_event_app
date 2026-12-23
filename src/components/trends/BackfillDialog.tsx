"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Archive, ExternalLink, Loader2, Search } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchWithAuth } from "@/lib/utils";
import { apiError } from "./trendStyles";

interface Suggestion {
  year: number;
  name: string;
  start_date: string | null;
  end_date: string | null;
  location: string | null;
  page_url: string | null;
  snapshot: { url: string; date: string; snapshots_in_year: number } | null;
  lookup_error: string | null;
  existing_edition: { event_id: number; name: string } | null;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  seriesId: number;
  seriesName: string;
  /** Year to suggest: one before the earliest edition */
  defaultYear: number;
  /** Called after the edition is created (before/while it is scraped) */
  onCreated: (event: { id: number; name: string }) => void;
}

type Step = "idle" | "looking" | "creating" | "scraping";

export function BackfillDialog({ open, onOpenChange, ...formProps }: Props) {
  // While creating/scraping the dialog can't be closed (the work would continue unseen)
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="w-[95vw] max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Archive className="h-4 w-4" aria-hidden /> Add past edition
          </DialogTitle>
          <DialogDescription>
            Finds last year&apos;s sponsor page in the Wayback Machine
            (web.archive.org), creates the edition and scrapes it. You can also
            paste any URL that still shows that year&apos;s sponsors.
          </DialogDescription>
        </DialogHeader>
        <BackfillForm
          {...formProps}
          onBusyChange={setBusy}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function BackfillForm({
  seriesId,
  seriesName,
  defaultYear,
  onCreated,
  onBusyChange,
  onDone,
}: Omit<Props, "open" | "onOpenChange"> & {
  onBusyChange: (busy: boolean) => void;
  onDone: () => void;
}) {
  const [year, setYear] = useState(String(defaultYear));
  const [pageUrl, setPageUrl] = useState("");
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [sponsorsUrl, setSponsorsUrl] = useState("");
  const [name, setName] = useState(`${seriesName} ${defaultYear}`);
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [step, setStepState] = useState<Step>("idle");
  const setStep = (s: Step) => {
    setStepState(s);
    onBusyChange(s === "creating" || s === "scraping");
  };

  const busy = step !== "idle";

  const lookUp = async () => {
    const y = Number(year);
    if (!Number.isInteger(y)) {
      toast.error("Enter a year, e.g. 2025");
      return;
    }
    setStep("looking");
    try {
      const params = new URLSearchParams({ year: String(y) });
      if (pageUrl.trim()) params.set("url", pageUrl.trim());
      const res = await fetchWithAuth(
        `/api/series/${seriesId}/backfill?${params}`,
      );
      if (!res.ok) throw new Error(await apiError(res, "Lookup failed"));
      const { data } = (await res.json()) as { data: Suggestion };
      setSuggestion(data);
      setName(data.name);
      setStartDate(data.start_date ?? "");
      setEndDate(data.end_date ?? "");
      if (!pageUrl.trim() && data.page_url) setPageUrl(data.page_url);
      setSponsorsUrl(data.snapshot?.url ?? "");
    } catch (error: any) {
      toast.error(error?.message || "Lookup failed");
    } finally {
      setStep("idle");
    }
  };

  const createAndScrape = async () => {
    if (!sponsorsUrl.trim()) {
      toast.error("Add the sponsor page URL for this edition");
      return;
    }
    setStep("creating");
    let created: { id: number; name: string } | null = null;
    try {
      const res = await fetchWithAuth(`/api/series/${seriesId}/backfill`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          edition_year: Number(year),
          sponsors_url: sponsorsUrl.trim(),
          name: name.trim() || undefined,
          start_date: startDate || undefined,
          end_date: endDate || undefined,
        }),
      });
      if (!res.ok)
        throw new Error(await apiError(res, "Failed to create the edition"));
      created = (await res.json()).data;
      onCreated(created!);
    } catch (error: any) {
      toast.error(error?.message || "Failed to create the edition");
      setStep("idle");
      return;
    }

    // Scrape the archived page with the normal scraper (can take a few minutes)
    setStep("scraping");
    try {
      const res = await fetchWithAuth("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_id: created!.id }),
      });
      if (!res.ok) throw new Error(await apiError(res, "Scrape failed"));
      const { changes } = await res.json();
      toast.success(
        changes?.added
          ? `${created!.name}: ${changes.added} sponsors found`
          : `${created!.name}: no sponsors found on that page. Try another snapshot or URL.`,
      );
    } catch (error: any) {
      toast.error(
        `${created!.name} was created, but scraping failed: ${error?.message || "unknown error"}. Use Scrape on the edition to retry.`,
        {
          duration: 10000,
        },
      );
    } finally {
      setStep("idle");
      onCreated(created!);
      onDone();
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[110px_1fr] gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="bf-year">Year</Label>
          <Input
            id="bf-year"
            inputMode="numeric"
            value={year}
            onChange={(e) => {
              setYear(e.target.value);
              setSuggestion(null);
              setName(`${seriesName} ${e.target.value}`);
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bf-page">Sponsor page to look up</Label>
          <Input
            id="bf-page"
            value={pageUrl}
            onChange={(e) => setPageUrl(e.target.value)}
            placeholder="Latest edition's sponsor link (default)"
          />
        </div>
      </div>

      <Button
        variant="outline"
        className="w-full gap-2"
        onClick={lookUp}
        disabled={busy}
      >
        {step === "looking" ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Search className="h-4 w-4" />
        )}
        {step === "looking" ? "Searching the archive…" : "Find archived page"}
      </Button>

      {suggestion?.existing_edition && (
        <Alert variant="destructive">
          <AlertDescription>
            The {suggestion.year} edition already exists: &quot;
            {suggestion.existing_edition.name}&quot;. Scrape it from the
            editions table instead.
          </AlertDescription>
        </Alert>
      )}
      {suggestion && !suggestion.existing_edition && (
        <div className="rounded-lg border bg-muted/30 p-3 text-sm">
          {suggestion.snapshot ? (
            <p>
              Found a snapshot from <strong>{suggestion.snapshot.date}</strong>{" "}
              ({suggestion.snapshot.snapshots_in_year} in {suggestion.year}).{" "}
              <a
                href={suggestion.snapshot.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
              >
                Open it <ExternalLink className="h-3 w-3" aria-hidden />
              </a>{" "}
              to check it lists the sponsors.
            </p>
          ) : (
            <p className="text-muted-foreground">
              {suggestion.lookup_error ??
                (suggestion.page_url
                  ? `No ${suggestion.year} snapshot of this page in the archive. Try the event's ${suggestion.year} sponsor page URL above, or paste a URL below.`
                  : "This series has no sponsor link to look up. Enter one above, or paste a URL below.")}
            </p>
          )}
        </div>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="bf-url">Sponsor page for this edition</Label>
        <Input
          id="bf-url"
          value={sponsorsUrl}
          onChange={(e) => setSponsorsUrl(e.target.value)}
          placeholder="https://web.archive.org/web/2025…/https://event.com/sponsors"
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="bf-name">Edition name</Label>
        <Input
          id="bf-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="bf-start">Start date</Label>
          <Input
            id="bf-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bf-end">End date</Label>
          <Input
            id="bf-end"
            type="date"
            value={endDate}
            min={startDate || undefined}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Dates default to the latest edition&apos;s dates moved to{" "}
        {year || "that year"}. The nightly scrape re-checks this page too;
        it only adds or updates sponsors, never removes them.
      </p>

      <Button
        className="w-full gap-2"
        onClick={createAndScrape}
        disabled={busy || !!suggestion?.existing_edition || !sponsorsUrl.trim()}
      >
        {(step === "creating" || step === "scraping") && (
          <Loader2 className="h-4 w-4 animate-spin" />
        )}
        {step === "creating"
          ? "Creating edition…"
          : step === "scraping"
            ? "Scraping sponsors (can take a few minutes)…"
            : "Create edition & scrape sponsors"}
      </Button>
    </div>
  );
}
