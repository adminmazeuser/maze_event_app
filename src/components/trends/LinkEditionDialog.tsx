"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { fetchWithAuth } from "@/lib/utils";
import { apiError } from "./trendStyles";
import type { SeriesListResponse } from "./types";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  seriesId: number;
  onLinked: () => void;
}

/** Add an existing event to this series as one of its editions. */
export function LinkEditionDialog({
  open,
  onOpenChange,
  seriesId,
  onLinked,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add existing event</DialogTitle>
          <DialogDescription>
            Make an event you already track an edition of this series.
          </DialogDescription>
        </DialogHeader>
        <LinkEditionForm
          seriesId={seriesId}
          onLinked={onLinked}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

function LinkEditionForm({
  seriesId,
  onLinked,
  onDone,
}: {
  seriesId: number;
  onLinked: () => void;
  onDone: () => void;
}) {
  const [eventId, setEventId] = useState("");
  const [saving, setSaving] = useState(false);

  const { data, isLoading } = useQuery<SeriesListResponse>({
    queryKey: ["series-list"],
    queryFn: async () => {
      const res = await fetchWithAuth("/api/series");
      if (!res.ok)
        throw new Error(await apiError(res, "Failed to load events"));
      return res.json();
    },
  });

  // Events not in this series: ungrouped ones first, then those in other series
  const options = useMemo(() => {
    if (!data) return [];
    const seriesName = new Map(data.data.map((s) => [s.id, s.name]));
    const others = data.data
      .filter((s) => s.id !== seriesId)
      .flatMap((s) =>
        s.editions.map((e) => ({ ...e, from: seriesName.get(s.id) ?? null })),
      );
    return [
      ...data.unassigned.map((e) => ({ ...e, from: null as string | null })),
      ...others,
    ];
  }, [data, seriesId]);

  const selected = options.find((o) => String(o.id) === eventId);

  const save = async () => {
    if (!selected) {
      toast.error("Choose an event");
      return;
    }
    setSaving(true);
    try {
      const res = await fetchWithAuth(`/api/series/${seriesId}/editions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event_id: selected.id,
        }),
      });
      if (!res.ok)
        throw new Error(await apiError(res, "Failed to add edition"));
      toast.success(`${selected.name} added`);
      onLinked();
      onDone();
    } catch (error: any) {
      toast.error(error?.message || "Failed to add edition");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label>Event</Label>
        <Select
          value={eventId}
          onValueChange={(v) => {
            setEventId(v);
          }}
        >
          <SelectTrigger>
            <SelectValue
              placeholder={isLoading ? "Loading…" : "Choose an event"}
            />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {options.length === 0 && !isLoading ? (
              <div className="px-2 py-1.5 text-sm text-muted-foreground">
                No other events
              </div>
            ) : (
              options.map((o) => (
                <SelectItem key={o.id} value={String(o.id)}>
                  {o.name}
                  {o.from ? ` (in ${o.from})` : ""}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
        {selected?.from && (
          <p className="text-xs text-muted-foreground">
            It will move out of &quot;{selected.from}&quot;.
          </p>
        )}
      </div>
      {selected && (
        <p className="text-xs text-muted-foreground">
          It will be the {selected.year} edition (the year of its start date).
        </p>
      )}
      <Button className="w-full" onClick={save} disabled={saving || !selected}>
        {saving ? "Adding…" : "Add to series"}
      </Button>
    </div>
  );
}
