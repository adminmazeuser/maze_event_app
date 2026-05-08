"use client";

import { useCallback, useEffect, useState } from "react";
import { useToast, toast as globalToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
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
import { Trash2, Plus, Save, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";

// ─── Types ───────────────────────────────────────────────────────────────────

interface SponsorTier {
  id: number;
  tier_name: string;
  monetary_value: number;
}

// One row in the mapping table: a found name + which canonical tier it maps to
interface MappingRow {
  foundName: string;
  mapsTo: string;       // canonical tier_name, empty string = unmapped
  monetaryValue: number;
  existingId: number | null; // null = not yet saved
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

  // Add-tier dialog
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [formData, setFormData] = useState({ name: "", monetaryValue: 0 });
  const [formError, setFormError] = useState<string | null>(null);
  const [formSaving, setFormSaving] = useState(false);

  // Save changes state
  const [saving, setSaving] = useState(false);

  // Mapping table pagination
  const [mappingPage, setMappingPage] = useState(1);

  // ensure Toaster is mounted via Providers; use exported globalToast to trigger toasts

  // ── Load data ──────────────────────────────────────────────────────────────

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [tiersRes, mappingsRes, sponsorTiersRes] = await Promise.all([
        apiFetch<{ data: SponsorTier[] }>("/api/tiers"),
        apiFetch<{ data: { id: number; found_name: string; tier_name: string; monetary_value: number }[] }>("/api/tier-mapping"),
        apiFetch<{ data: string[] }>("/api/sponsor-tiers"),
      ]);

      setTiers(tiersRes.data);

      // Build a lookup: foundName (lowercase) → existing mapping record
      const existingByName = new Map(
        mappingsRes.data.map((m) => [m.found_name.toLowerCase(), m]),
      );

      // Union of all found names (from sponsors) + any already mapped names
      const allFoundNames = new Set<string>([
        ...sponsorTiersRes.data,
        ...mappingsRes.data.map((m) => m.found_name),
      ]);

      const rows: MappingRow[] = Array.from(allFoundNames).map((name) => {
        const existing = existingByName.get(name.toLowerCase());
        return {
          foundName: name,
          mapsTo: existing?.tier_name ?? "",
          monetaryValue: existing?.monetary_value ?? 0,
          existingId: existing?.id ?? null,
          isDirty: false,
        };
      });

      setMappings(rows);
      setMappingPage(1);
    } catch (err) {
      console.error("Failed to load settings:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ── Tier CRUD ──────────────────────────────────────────────────────────────

  const handleOpenDialog = () => {
    setFormData({ name: "", monetaryValue: 0 });
    setFormError(null);
    setIsDialogOpen(true);
  };

  const handleCloseDialog = () => {
    setIsDialogOpen(false);
  };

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

  const handleDeleteTier = async (id: number) => {
    const tier = tiers.find((t) => t.id === id);
    if (!tier) return;
    // Removed browser confirm() to avoid blocking alert dialogs; proceed with delete and show toast.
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

  // Save all dirty mapping rows to the API
  const handleSaveChanges = async () => {
    const dirty = mappings.filter((m) => m.isDirty);
    if (dirty.length === 0) {
      globalToast({ title: "No changes to save" });
      return;
    }

    setSaving(true);
    try {
      for (const row of dirty) {
        // If previously saved, delete the old record first
        if (row.existingId !== null) {
          await apiFetch(
            `/api/tier-mapping?found_name=${encodeURIComponent(row.foundName)}`,
            { method: "DELETE" },
          );
        }

        // Only create a new mapping if a tier was selected
        if (row.mapsTo) {
          const tier = tiers.find((t) => t.tier_name === row.mapsTo);
          if (tier) {
            await apiFetch("/api/tier-mapping", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ found_name: row.foundName, tier_id: tier.id }),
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

  const totalMappingPages = Math.max(1, Math.ceil(mappings.length / MAPPING_PAGE_SIZE));
  const paginatedMappings = mappings.slice(
    (mappingPage - 1) * MAPPING_PAGE_SIZE,
    mappingPage * MAPPING_PAGE_SIZE,
  );

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="h-full flex flex-col overflow-hidden p-6 gap-6 relative">
      {/* Header */}
      <div className="flex items-center justify-between flex-shrink-0">
        <div className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">Settings</h1>
          <p className="text-muted-foreground">
            Manage sponsor tiers and their monetary values shown to subscribers.
          </p>
        </div>
        <Button onClick={handleSaveChanges} className="gap-2" size="lg" disabled={saving || loading}>
          <Save className="h-5 w-5" />
          {saving ? "Saving…" : "Save Changes"}
        </Button>
      </div>

      {/* Sponsor Tiers Section */}
      <div className="space-y-4 flex-shrink-0">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold flex items-center gap-2">
              <span className="text-2xl">🏆</span> Sponsor Tiers
            </h2>
            <p className="text-sm text-muted-foreground">
              Define the canonical tier names and their monetary value (USD) shown to subscribers.
            </p>
          </div>
          <Button onClick={handleOpenDialog} className="gap-2" disabled={loading}>
            <Plus className="h-4 w-4" />
            Add Tier
          </Button>
        </div>

        <div className="border rounded-lg overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Shown Name</TableHead>
                <TableHead>Monetary Value (USD)</TableHead>
                <TableHead className="w-20">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tiers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground py-8">
                    No tiers yet. Click &quot;Add Tier&quot; to create one.
                  </TableCell>
                </TableRow>
              ) : (
                tiers.map((tier) => (
                  <TableRow key={tier.id}>
                    <TableCell className="font-medium">{tier.tier_name}</TableCell>
                    <TableCell>
                      <span className="flex items-center gap-1">
                        ${Number(tier.monetary_value).toLocaleString()}
                      </span>
                    </TableCell>
                    <TableCell>
                      <button
                        onClick={() => handleDeleteTier(tier.id)}
                        className="text-destructive hover:text-destructive/80"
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

      {/* Loading overlay so page doesn't go white when reloading data */}
      {loading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80">
          <div className="rounded-md bg-card/90 px-6 py-4 shadow flex items-center gap-3">
            <Loader2 className="h-6 w-6 animate-spin text-black" />
            <div className="text-base font-medium text-black">Loading…</div>
          </div>
        </div>
      )}

      {/* Tier Name Mapping Section — fills remaining height, scrolls internally */}
      <div className="flex flex-col flex-1 min-h-0 gap-4">
        <div className="flex-shrink-0 space-y-1">
          <h2 className="text-xl font-semibold">Tier Name Mapping</h2>
          <p className="text-sm text-muted-foreground">
            Sponsor tier names discovered while refreshing event data. Map each found name to a shown tier.
          </p>
        </div>

        <div className="border rounded-lg overflow-hidden flex flex-col flex-1 min-h-0">
          {/* Table with sticky header and scrollable body */}
          <div className="overflow-y-auto flex-1">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-background shadow-[0_1px_0_0_hsl(var(--border))]">
                <TableRow>
                  <TableHead>Found Name (from refreshed events)</TableHead>
                  <TableHead>Maps To (Shown Tier)</TableHead>
                  <TableHead>Monetary Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedMappings.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center text-muted-foreground py-8">
                      No sponsor tier names found yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedMappings.map((mapping) => (
                    <TableRow key={mapping.foundName}>
                      <TableCell className="font-medium">{mapping.foundName}</TableCell>
                      <TableCell>
                        <Select
                          value={mapping.mapsTo}
                          onValueChange={(value) =>
                            handleMappingChange(mapping.foundName, value)
                          }
                        >
                          <SelectTrigger className="w-40">
                            <SelectValue placeholder="Select tier" />
                          </SelectTrigger>
                          <SelectContent>
                            {tiers.map((tier) => (
                              <SelectItem key={tier.id} value={tier.tier_name}>
                                {tier.tier_name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        {mapping.monetaryValue > 0
                          ? `$${Number(mapping.monetaryValue).toLocaleString()}`
                          : "—"}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination bar */}
          <div className="flex-shrink-0 border-t px-4 py-3 flex items-center justify-between text-sm text-muted-foreground">
            <span>
              {mappings.length === 0
                ? "No entries"
                : `${(mappingPage - 1) * MAPPING_PAGE_SIZE + 1}–${Math.min(
                    mappingPage * MAPPING_PAGE_SIZE,
                    mappings.length,
                  )} of ${mappings.length}`}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={() => setMappingPage((p) => Math.max(1, p - 1))}
                disabled={mappingPage === 1}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span>
                Page {mappingPage} of {totalMappingPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-7 w-7 p-0"
                onClick={() => setMappingPage((p) => Math.min(totalMappingPages, p + 1))}
                disabled={mappingPage === totalMappingPages}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Add Sponsor Tier Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Sponsor Tier</DialogTitle>
          </DialogHeader>

          <div className="space-y-6">
            {/* Tier Name */}
            <div className="space-y-2">
              <Label htmlFor="tier-name">Tier Name</Label>
              <Input
                id="tier-name"
                placeholder="e.g. Platinum"
                value={formData.name}
                onChange={(e) =>
                  setFormData({ ...formData, name: e.target.value })
                }
              />
            </div>

            {/* Monetary Value */}
            <div className="space-y-2">
              <Label htmlFor="monetary-value">Monetary Value (USD)</Label>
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
              />
            </div>

            {formError && (
              <p className="text-sm text-destructive">{formError}</p>
            )}

            {/* Action Buttons */}
            <div className="flex gap-2 justify-end pt-4">
              <Button variant="outline" onClick={handleCloseDialog} disabled={formSaving}>
                Cancel
              </Button>
              <Button onClick={handleAddTier} disabled={formSaving}>
                {formSaving ? "Adding…" : "Add Tier"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
