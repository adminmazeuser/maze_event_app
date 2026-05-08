"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { X } from "lucide-react";

interface EventOption {
  id: string | number;
  name: string;
}

interface SponsorsFiltersProps {
  // Required
  searchQuery: string;
  onSearchChange: (v: string) => void;
  sponsorOptions?: string[];
  selectedSponsors?: string[];
  onSelectedSponsorsChange?: (next: string[]) => void;
  onLoadMoreSponsors?: () => void;
  sponsorsHasMore?: boolean;
  sponsorsLoadingMore?: boolean;
  showSponsorSelect?: boolean;
  showSearch?: boolean;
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
  sponsorOptions,
  selectedSponsors,
  onSelectedSponsorsChange,
  onLoadMoreSponsors,
  sponsorsHasMore,
  sponsorsLoadingMore,
  showSponsorSelect = true,
  showSearch = true,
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
  const [sponsorsOpen, setSponsorsOpen] = useState(false);

  const filteredSponsorOptions = useMemo(() => {
    const opts = sponsorOptions ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return opts;
    return opts.filter((name) => name.toLowerCase().includes(q));
  }, [sponsorOptions, searchQuery]);

  if (layout === "grouped-panel") {
    return (
      <div className="flex flex-wrap items-end gap-4">
        {showSponsorSelect ? (
          <div className="w-full max-w-[420px] min-w-[240px]">
            <label className="text-sm font-medium text-muted-foreground block mb-1">
              Select Sponsors
            </label>
            {sponsorOptions && selectedSponsors && onSelectedSponsorsChange ? (
              <div className="relative">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full justify-between gap-2"
                  onClick={() => setSponsorsOpen((v) => !v)}
                >
                  {selectedSponsors.length === 0 ? (
                    <span className="text-muted-foreground">All Sponsors</span>
                  ) : (
                    <span className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {selectedSponsors.slice(0, 3).map((name) => (
                        <span
                          key={name}
                          className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2 py-0.5 text-xs max-w-[140px]"
                          title={name}
                        >
                          <span className="truncate">{name}</span>
                          <button
                            type="button"
                            className="ml-0.5 inline-flex h-4 w-4 items-center justify-center rounded-full border bg-background text-muted-foreground hover:text-foreground"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectedSponsorsChange(
                                selectedSponsors.filter((s) => s !== name),
                              );
                            }}
                            aria-label={`Remove ${name}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                      {selectedSponsors.length > 3 ? (
                        <span className="text-xs text-muted-foreground">
                          +{selectedSponsors.length - 3} more
                        </span>
                      ) : null}
                    </span>
                  )}
                  <span className="text-muted-foreground">▾</span>
                </Button>

                {sponsorsOpen && (
                  <div className="absolute z-30 mt-2 w-full rounded-md border bg-background shadow-lg">
                    <div className="p-2 border-b">
                      <Input
                        placeholder="Search sponsors..."
                        value={searchQuery}
                        onChange={(e) => onSearchChange(e.target.value)}
                        className="h-9"
                      />
                    </div>
                    <div
                      className="max-h-64 overflow-y-auto p-2"
                      onScroll={(e) => {
                        const el = e.currentTarget;
                        const nearBottom =
                          el.scrollTop + el.clientHeight >=
                          el.scrollHeight - 24;
                        if (
                          nearBottom &&
                          sponsorsHasMore &&
                          !sponsorsLoadingMore &&
                          onLoadMoreSponsors
                        ) {
                          onLoadMoreSponsors();
                        }
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 pb-2">
                        <Button
                          type="button"
                          variant="ghost"
                          className="h-8 px-2 text-xs"
                          onClick={() => onSelectedSponsorsChange([])}
                        >
                          Clear
                        </Button>
                        {sponsorsLoadingMore ? (
                          <span className="text-xs text-muted-foreground">
                            Loading…
                          </span>
                        ) : null}
                      </div>

                      {filteredSponsorOptions.length === 0 ? (
                        <div className="py-6 text-center text-sm text-muted-foreground">
                          No sponsors found
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {filteredSponsorOptions.map((name) => {
                            const checked = selectedSponsors.includes(name);
                            return (
                              <label
                                key={name}
                                className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted cursor-pointer"
                              >
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={() => {
                                    const set = new Set(selectedSponsors);
                                    if (set.has(name)) set.delete(name);
                                    else set.add(name);
                                    onSelectedSponsorsChange(Array.from(set));
                                  }}
                                />
                                <span className="text-sm truncate">{name}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <select
                className={`w-full rounded-md border border-input bg-background px-3 py-2 text-sm ${
                  filterEvent === "all" ? "text-gray-500" : "text-foreground"
                }`}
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
            )}
          </div>
        ) : null}

        {showSearch ? (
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
        ) : null}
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
