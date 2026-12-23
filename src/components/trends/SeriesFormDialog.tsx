"use client";

import { useState } from "react";
import { toast } from "sonner";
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
import { Textarea } from "@/components/ui/textarea";
import { fetchWithAuth } from "@/lib/utils";
import { apiError } from "./trendStyles";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Edit this series; omit to create one */
  series?: {
    id: number;
    name: string;
    website_url: string | null;
    description: string | null;
  } | null;
  /** When creating: events to put in the new series */
  initialEventIds?: number[];
  initialName?: string;
  onSaved: (series: { id: number; name: string }) => void;
}

export function SeriesFormDialog({ open, onOpenChange, ...formProps }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {formProps.series ? "Edit series" : "New series"}
          </DialogTitle>
          <DialogDescription>
            A series groups the yearly editions of one event (e.g. Web Summit
            2025 and 2026).
          </DialogDescription>
        </DialogHeader>
        {/* Mounted only while open, so the fields start fresh each time */}
        <SeriesForm {...formProps} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function SeriesForm({
  series,
  initialEventIds,
  initialName,
  onSaved,
  onDone,
}: Omit<Props, "open" | "onOpenChange"> & { onDone: () => void }) {
  const [name, setName] = useState(series?.name ?? initialName ?? "");
  const [website, setWebsite] = useState(series?.website_url ?? "");
  const [description, setDescription] = useState(series?.description ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim()) {
      toast.error("Series name is required");
      return;
    }
    setSaving(true);
    try {
      const res = await fetchWithAuth(
        series ? `/api/series/${series.id}` : "/api/series",
        {
          method: series ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            website_url: website.trim() || null,
            description: description.trim() || null,
            ...(series ? {} : { event_ids: initialEventIds ?? [] }),
          }),
        },
      );
      if (!res.ok)
        throw new Error(await apiError(res, "Failed to save series"));
      const { data } = await res.json();
      toast.success(series ? "Series updated" : "Series created");
      onSaved(data);
      onDone();
    } catch (error: any) {
      toast.error(error?.message || "Failed to save series");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="series-name">Name</Label>
        <Input
          id="series-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Web Summit"
        />
        <p className="text-xs text-muted-foreground">
          Without the year: editions add it.
        </p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="series-website">Website (optional)</Label>
        <Input
          id="series-website"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          placeholder="https://websummit.com"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="series-description">Notes (optional)</Label>
        <Textarea
          id="series-description"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <Button className="w-full" onClick={save} disabled={saving}>
        {saving ? "Saving…" : series ? "Save changes" : "Create series"}
      </Button>
    </div>
  );
}
