"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast as globalToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import {
  Trash2,
  Plus,
  Save,
  Tag,
  Loader2,
} from "lucide-react";
import { EventPagination } from "@/components/events/EventPagination";

// ─── Types ───────────────────────────────────────────────────────────────────

interface SponsorTier {
  id: number;
  tier_name: string;
  monetary_value: number;
  rank: number | null;
}

// Tier rank options: higher = bigger sponsorship (used for upgrade/downgrade trends)
const RANK_OPTIONS = Array.from({ length: 10 }, (_, i) => 10 - i);

interface MappingRow {
  foundName: string;
  mapsTo: string;
  monetaryValue: number;
  existingId: number | null;
  isDirty: boolean;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "Request failed");
  return json as T;
}

const MAPPING_PAGE_SIZE = 10;

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function SettingsPage() {
  const [tiers, setTiers] = useState<SponsorTier[]>([]);
  const [mappings, setMappings] = useState<MappingRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [formData, setFormData] = useState<{ name: string; monetaryValue: number; rank: number | null }>({
    name: "",
    monetaryValue: 0,
    rank: null,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [formSaving, setFormSaving] = useState(false);

  const [saving, setSaving] = useState(false);
  const [mappingPage, setMappingPage] = useState(1);

  // Incrementing this triggers the effect to re-fetch without calling setState
  // synchronously inside the effect body (which the linter forbids).
  const [refreshKey, setRefreshKey] = useState(0);

  // ── Load data ──────────────────────────────────────────────────────────────

  // Called from handlers (button clicks), never from an effect.
  // Setting loading=true here is safe because it happens inside an event handler.
  const loadData = useCallback(() => {
    setLoading(true);
    setRefreshKey((k) => k + 1);
  }, []);

  useEffect(() => {
    let active = true;

    async function fetchAll() {
      try {
        // All setState calls happen after this await — no synchronous setState
        // in the effect body, which satisfies the linter rule.
        const [tiersRes, mappingsRes, sponsorTiersRes] = await Promise.all([
          apiFetch<{ data: SponsorTier[] }>("/api/tiers"),
          apiFetch<{
            data: {
              id: number;
              found_name: string;
              tier_name: string;
              monetary_value: number;
            }[];
          }>("/api/tier-mapping"),
          apiFetch<{ data: string[] }>("/api/sponsor-tiers"),
        ]);
console.log("tiersRes==============>",tiersRes)
console.log("mappingsRes==============>",mappingsRes)
console.log("sponsorTiersRes==============>",sponsorTiersRes)
        if (!active) return;

        const existingByName = new Map(
          mappingsRes.data.map((m) => [m.found_name.toLowerCase(), m]),
        );
        // Canonical tier names — found-names that ARE one of these need no
        // mapping (e.g. "Gold" -> Gold), so they're excluded from the list.
        const tierNames = new Set(
          tiersRes.data.map((t) => t.tier_name.toLowerCase()),
        );
        const allFoundNames = new Set<string>([
          ...sponsorTiersRes.data,
          ...mappingsRes.data.map((m) => m.found_name),
        ]);

        const rows: MappingRow[] = Array.from(allFoundNames)
          .filter((name) => !tierNames.has(name.toLowerCase()))
          .map((name) => {
            const existing = existingByName.get(name.toLowerCase());
            return {
              foundName: name,
              mapsTo: existing?.tier_name ?? "",
              monetaryValue: existing?.monetary_value ?? 0,
              existingId: existing?.id ?? null,
              isDirty: false,
            };
          });

        setTiers(tiersRes.data);
        setMappings(rows);
        setMappingPage(1);
      } catch (err) {
        console.error("Failed to load settings:", err);
      } finally {
        if (active) setLoading(false);
      }
    }

    void fetchAll();
    return () => {
      active = false;
    };
  }, [refreshKey]);

  // ── Tier CRUD ──────────────────────────────────────────────────────────────

  const handleOpenDialog = () => {
    setFormData({ name: "", monetaryValue: 0, rank: null });
    setFormError(null);
    setIsDialogOpen(true);
  };

  const handleCloseDialog = () => setIsDialogOpen(false);

  const handleAddTier = async () => {
    if (!formData.name.trim()) {
      setFormError("Please enter a tier name");
      return;
    }
    if (formData.monetaryValue <= 0) {
      setFormError("Please enter a valid monetary value");
      return;
    }

    setFormSaving(true);
    setFormError(null);
    try {
      await apiFetch("/api/tiers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tier_name: formData.name.trim(),
          monetary_value: formData.monetaryValue,
          rank: formData.rank,
        }),
      });
      handleCloseDialog();
      await loadData();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : "Failed to add tier");
    } finally {
      setFormSaving(false);
    }
  };

  const handleRankChange = async (tier: SponsorTier, value: string) => {
    const rank = value === "none" ? null : Number(value);
    setTiers((prev) => prev.map((t) => (t.id === tier.id ? { ...t, rank } : t)));
    try {
      await apiFetch(`/api/tiers/${tier.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rank }),
      });
      globalToast({ title: "Rank saved", description: `${tier.tier_name}: ${rank ?? "no rank"}` });
    } catch (err: unknown) {
      setTiers((prev) => prev.map((t) => (t.id === tier.id ? { ...t, rank: tier.rank } : t)));
      globalToast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Could not save the rank",
        variant: "destructive",
      });
    }
  };

  const handleDeleteTier = async (id: number) => {
    const tier = tiers.find((t) => t.id === id);
    if (!tier) return;
    try {
      await apiFetch(`/api/tiers/${id}`, { method: "DELETE" });
      await loadData();
      globalToast({ title: "Tier deleted", description: `Deleted \"${tier.tier_name}\"` });
    } catch (err: unknown) {
      globalToast({
        title: "Delete failed",
        description: err instanceof Error ? err.message : "Delete failed",
        variant: "destructive",
      });
    }
  };

  // ── Mapping ────────────────────────────────────────────────────────────────

  const handleMappingChange = (foundName: string, mapsTo: string) => {
    const selectedTier = tiers.find((t) => t.tier_name === mapsTo);
    setMappings((prev) =>
      prev.map((m) =>
        m.foundName === foundName
          ? {
              ...m,
              mapsTo,
              monetaryValue: selectedTier?.monetary_value ?? 0,
              isDirty: true,
            }
          : m,
      ),
    );
  };

  const handleSaveChanges = async () => {
    const dirty = mappings.filter((m) => m.isDirty);
    if (dirty.length === 0) {
      globalToast({ title: "No changes to save" });
      return;
    }

    setSaving(true);
    try {
      for (const row of dirty) {
        if (row.existingId !== null) {
          await apiFetch(
            `/api/tier-mapping?found_name=${encodeURIComponent(row.foundName)}`,
            { method: "DELETE" },
          );
        }
        if (row.mapsTo) {
          const tier = tiers.find((t) => t.tier_name === row.mapsTo);
          if (tier) {
            await apiFetch("/api/tier-mapping", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                found_name: row.foundName,
                tier_id: tier.id,
              }),
            });
          }
        }
      }
      await loadData();
      globalToast({ title: "Changes saved", description: "Changes saved successfully!" });
    } catch (err: unknown) {
      globalToast({
        title: "Save failed",
        description: err instanceof Error ? err.message : "Save failed",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  // ── Pagination ─────────────────────────────────────────────────────────────

  const totalMappingPages = Math.max(
    1,
    Math.ceil(mappings.length / MAPPING_PAGE_SIZE),
  );
  const paginatedMappings = mappings.slice(
    (mappingPage - 1) * MAPPING_PAGE_SIZE,
    mappingPage * MAPPING_PAGE_SIZE,
  );

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="h-full flex flex-col overflow-hidden bg-muted/20 relative">
      {/* ── Page Header ── */}
      <div className="flex-shrink-0 flex items-center justify-between px-8 py-5 bg-background border-b">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Settings
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Manage sponsor tiers and their monetary values shown to subscribers.
          </p>
        </div>
        <Button
          onClick={handleSaveChanges}
          disabled={saving || loading}
          className="gap-2 bg-blue-600 hover:bg-blue-700 text-white font-medium px-5"
        >
          <Save className="h-4 w-4" />
          {saving ? "Saving…" : "Save Changes"}
        </Button>
      </div>

      {/* ── Scrollable body ── */}
      <div className="flex-1 overflow-y-auto px-8 py-7 min-h-0">
        <div className="flex flex-col gap-7 overflow-y-auto">
        {/* ── Sponsor Tiers card ── */}
        <div className="bg-background border rounded-xl shadow-sm overflow-hidden flex-shrink-0">
          {/* Card header */}
          <div className="flex items-center justify-between px-6 py-4 border-b">
            <div>
              <h2 className="text-base font-semibold flex items-center gap-2 text-foreground">
                <Tag className="h-4 w-4 text-muted-foreground" />
                Sponsor Tiers
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Define the canonical tier names and their monetary value (USD)
                shown to subscribers. Rank orders the tiers (higher = bigger
                sponsorship) for upgrade/downgrade trends.
              </p>
            </div>
            <Button
              onClick={handleOpenDialog}
              disabled={loading}
              className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium h-9 px-4"
            >
              <Plus className="h-4 w-4" />
              Add Tier
            </Button>
          </div>

          {/* Table */}
          <div className="overflow-x-auto">
            <Table>
            <TableHeader>
              <TableRow className="bg-muted/30 hover:bg-muted/30">
                <TableHead className="pl-6 text-xs font-semibold uppercase tracking-wider text-muted-foreground h-10">
                  Shown Name
                </TableHead>
                <TableHead className="text-xs font-semibold uppercase tracking-wider text-muted-foreground h-10">
                  Monetary Value (USD)
                </TableHead>
                <TableHead className="text-xs font-semibold uppercase tracking-wider text-muted-foreground h-10">
                  Rank
                </TableHead>
                <TableHead className="w-24 text-xs font-semibold uppercase tracking-wider text-muted-foreground h-10">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tiers.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={4}
                    className="text-center text-muted-foreground py-10 text-sm"
                  >
                    No tiers yet. Click &quot;Add Tier&quot; to create one.
                  </TableCell>
                </TableRow>
              ) : (
                tiers.map((tier) => (
                  <TableRow
                    key={tier.id}
                    className="hover:bg-muted/20 border-b last:border-0"
                  >
                    {/* Shown Name — input-style box */}
                    <TableCell className="pl-6 py-3">
                      <div className="inline-flex items-center border border-border rounded-md px-3 py-1.5 text-sm font-medium bg-background text-foreground min-w-[180px]">
                        {tier.tier_name}
                      </div>
                    </TableCell>

                    {/* Monetary Value — prefix-box style */}
                    <TableCell className="py-3">
                      <div className="inline-flex items-center border border-border rounded-md overflow-hidden bg-background text-sm">
                        <span className="px-2.5 py-1.5 bg-muted text-muted-foreground border-r border-border select-none">
                          $
                        </span>
                        <span className="px-3 py-1.5 font-medium text-foreground min-w-[72px]">
                          {Number(tier.monetary_value).toLocaleString()}
                        </span>
                      </div>
                    </TableCell>

                    {/* Rank */}
                    <TableCell className="py-3">
                      <Select
                        value={tier.rank != null ? String(tier.rank) : "none"}
                        onValueChange={(v) => handleRankChange(tier, v)}
                      >
                        <SelectTrigger className="h-8 w-[96px] text-sm" aria-label={`Rank of ${tier.tier_name}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">—</SelectItem>
                          {RANK_OPTIONS.map((r) => (
                            <SelectItem key={r} value={String(r)}>
                              {r}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>

                    {/* Delete */}
                    <TableCell className="py-3">
                      <button
                        onClick={() => handleDeleteTier(tier.id)}
                        className="text-rose-500 hover:text-rose-600 transition-colors p-1 rounded hover:bg-rose-50"
                        title="Delete tier"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          </div>
        </div>

        {/* ── Tier Name Mapping card — fills remaining height, scrolls internally ── */}
        <div className="bg-background border rounded-xl shadow-sm overflow-hidden flex flex-col flex-1 min-h-0">
          {/* Card header */}
          <div className="flex-shrink-0 px-6 py-4 border-b">
            <h2 className="text-base font-semibold text-foreground">
              Tier Name Mapping
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Sponsor tier names discovered while refreshing event data. Map
              each found name to a shown tier.
            </p>
          </div>

          {/* Scrollable table body */}
          <div className="overflow-y-auto flex-1">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-muted/30 shadow-[0_1px_0_0_hsl(var(--border))]">
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-6 text-xs font-semibold uppercase tracking-wider text-muted-foreground h-10">
                    Found Name (from refreshed events)
                  </TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-muted-foreground h-10">
                    Maps To (Shown Tier)
                  </TableHead>
                  <TableHead className="text-xs font-semibold uppercase tracking-wider text-muted-foreground h-10">
                    Monetary Value
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedMappings.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={3}
                      className="text-center text-muted-foreground py-10 text-sm"
                    >
                      No sponsor tier names found yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedMappings.map((mapping) => (
                    <TableRow
                      key={mapping.foundName}
                      className="hover:bg-muted/20 border-b last:border-0"
                    >
                      {/* Found name — badge/chip */}
                      <TableCell className="pl-6 py-3">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-secondary text-secondary-foreground border border-border tracking-wide">
                          {mapping.foundName}
                        </span>
                      </TableCell>

                      {/* Maps To — select */}
                      <TableCell className="py-3">
                        <Select
                          value={mapping.mapsTo}
                          onValueChange={(value) =>
                            handleMappingChange(mapping.foundName, value)
                          }
                        >
                          <SelectTrigger className="w-44 h-8 text-sm">
                            <SelectValue placeholder="Select tier" />
                          </SelectTrigger>
                          <SelectContent>
                            {tiers.map((tier) => (
                              <SelectItem
                                key={tier.id}
                                value={tier.tier_name}
                                className="text-sm"
                              >
                                {tier.tier_name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>

                      {/* Monetary Value */}
                      <TableCell className="py-3 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                        {mapping.monetaryValue > 0 ? (
                          `$${Number(mapping.monetaryValue).toLocaleString()}`
                        ) : (
                          <span className="text-muted-foreground font-normal">
                            —
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination bar */}
          <div className="flex-shrink-0 border-t bg-muted/10 px-6 py-3">
            <EventPagination
              page={mappingPage}
              totalPages={totalMappingPages}
              totalItems={mappings.length}
              itemsPerPage={MAPPING_PAGE_SIZE}
              onPageChange={setMappingPage}
            />
          </div>
        </div>
        </div>

        {/* Loading: the project's standard spinner over this page only, so
            the content stays in place (no white flash) while data reloads */}
        {loading && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/60">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        )}
      </div>
      {/* end scrollable body */}

      {/* ── Add Tier Dialog ── */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">
              Add Sponsor Tier
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-5 pt-1">
            <div className="space-y-1.5">
              <Label htmlFor="tier-name" className="text-sm font-medium">
                Tier Name
              </Label>
              <Input
                id="tier-name"
                placeholder="e.g. Platinum"
                value={formData.name}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
                className="h-9 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="monetary-value" className="text-sm font-medium">
                Monetary Value (USD)
              </Label>
              <div className="flex items-center border border-border rounded-md overflow-hidden bg-background focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-0">
                <span className="px-3 py-2 bg-muted text-muted-foreground text-sm border-r border-border select-none">
                  $
                </span>
                <Input
                  id="monetary-value"
                  placeholder="e.g. 50000"
                  type="number"
                  min="0"
                  value={formData.monetaryValue || ""}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      monetaryValue: parseFloat(e.target.value) || 0,
                    })
                  }
                  className="border-0 shadow-none h-9 text-sm focus-visible:ring-0 rounded-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium">Rank (optional)</Label>
              <Select
                value={formData.rank != null ? String(formData.rank) : "none"}
                onValueChange={(v) => setFormData({ ...formData, rank: v === "none" ? null : Number(v) })}
              >
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No rank</SelectItem>
                  {RANK_OPTIONS.map((r) => (
                    <SelectItem key={r} value={String(r)}>
                      {r}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Higher = bigger sponsorship. Diamond is 5, Bronze is 1.</p>
            </div>

            {formError && (
              <p className="text-xs text-destructive">{formError}</p>
            )}

            <div className="flex gap-2 justify-end pt-2">
              <Button
                variant="outline"
                onClick={handleCloseDialog}
                disabled={formSaving}
                className="h-9 text-sm"
              >
                Cancel
              </Button>
              <Button
                onClick={handleAddTier}
                disabled={formSaving}
                className="h-9 text-sm bg-blue-600 hover:bg-blue-700 text-white"
              >
                {formSaving ? "Adding…" : "Add Tier"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
