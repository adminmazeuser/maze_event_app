"use client";

import { Input } from "@/components/ui/input";

interface EventOption {
  id: string | number;
  name: string;
}

interface SponsorsFiltersProps {
  // Required
  searchQuery: string;
  onSearchChange: (v: string) => void;
  filterEvent: string;
  onEventChange: (v: string) => void;
  events: EventOption[];
  filterTier: string;
  onTierChange: (v: string) => void;
  uniqueTiers: string[];
  // Optional (admin-only)
  filterChanged?: string;
  onChangedChange?: (v: string) => void;
  // Layout variant
  layout?: "horizontal" | "grouped-panel";
}

export function SponsorsFilters({
  searchQuery,
  onSearchChange,
  filterEvent,
  onEventChange,
  events,
  filterTier,
  onTierChange,
  uniqueTiers,
  filterChanged,
  onChangedChange,
  layout = "horizontal",
}: SponsorsFiltersProps) {
  if (layout === "grouped-panel") {
    return (
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex-1 min-w-[200px]">
          <label className="text-sm font-medium text-muted-foreground block mb-1">
            Select Sponsors
          </label>
          <select
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={filterEvent}
            onChange={(e) => onEventChange(e.target.value)}
          >
            <option value="all">All Sponsors</option>
            {events.map((evt) => (
              <option key={String(evt.id)} value={String(evt.id)}>
                From {evt.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex-1 min-w-[200px]">
          <label className="text-sm font-medium text-muted-foreground block mb-1">
            Search
          </label>
          <Input
            placeholder="Search sponsor name..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Input
        placeholder="Search sponsor name..."
        value={searchQuery}
        onChange={(e) => onSearchChange(e.target.value)}
        className="w-56"
      />
      <select
        className="rounded-md border border-input bg-background px-3 py-2 text-sm"
        value={filterEvent}
        onChange={(e) => onEventChange(e.target.value)}
      >
        <option value="all">All Events</option>
        {events.map((evt) => (
          <option key={String(evt.id)} value={String(evt.id)}>
            {evt.name}
          </option>
        ))}
      </select>
      <select
        className="rounded-md border border-input bg-background px-3 py-2 text-sm"
        value={filterTier}
        onChange={(e) => onTierChange(e.target.value)}
      >
        <option value="all">All Tiers</option>
        {uniqueTiers.map((tier) => (
          <option key={tier} value={tier}>
            {tier}
          </option>
        ))}
      </select>
      {filterChanged !== undefined && onChangedChange && (
        <select
          className="rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={filterChanged}
          onChange={(e) => onChangedChange(e.target.value)}
        >
          <option value="all">All Status</option>
          <option value="changed">Changed Only</option>
          <option value="unchanged">Unchanged Only</option>
        </select>
      )}
    </div>
  );
}
