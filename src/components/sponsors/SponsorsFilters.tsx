"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { X } from "lucide-react";

interface EventOption {
  id: string | number;
  name: string;
}

export interface FilterItemConfig {
  label?: string;
  placeholder?: string;
  className?: string;
  hidden?: boolean;
}

export interface SponsorsFiltersItems {
  search?: FilterItemConfig;
  sponsor?: FilterItemConfig;
  event?: FilterItemConfig;
  tier?: FilterItemConfig;
  changed?: FilterItemConfig;
}

interface SponsorsFiltersProps {
  // Data
  searchQuery: string;
  onSearchChange: (v: string) => void;
  sponsorOptions?: string[];
  selectedSponsors?: string[];
  onSelectedSponsorsChange?: (next: string[]) => void;
  onLoadMoreSponsors?: () => void;
  sponsorsHasMore?: boolean;
  sponsorsLoadingMore?: boolean;
  filterEvent: string;
  onEventChange: (v: string) => void;
  events: EventOption[];
  filterTier: string;
  onTierChange: (v: string) => void;
  uniqueTiers: string[];
  filterChanged?: string;
  onChangedChange?: (v: string) => void;
  // Layout & per-item config
  layout?: "horizontal" | "grouped-panel";
  items?: SponsorsFiltersItems;
}

const DEFAULTS: Record<keyof SponsorsFiltersItems, FilterItemConfig> = {
  search: { label: "Search", placeholder: "Search sponsor name..." },
  sponsor: { label: "Select Sponsors", placeholder: "All Sponsors" },
  event: { label: "Event", placeholder: "All Events" },
  tier: { label: "Tier", placeholder: "All Tiers" },
  changed: { label: "Status", placeholder: "All Status" },
};

function resolveItem(
  items: SponsorsFiltersItems | undefined,
  key: keyof SponsorsFiltersItems,
): FilterItemConfig {
  return { ...DEFAULTS[key], ...(items?.[key] ?? {}) };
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
  filterEvent,
  onEventChange,
  events,
  filterTier,
  onTierChange,
  uniqueTiers,
  filterChanged,
  onChangedChange,
  layout = "horizontal",
  items,
}: SponsorsFiltersProps) {
  const [sponsorsOpen, setSponsorsOpen] = useState(false);
  const sponsorDropdownRef = useRef<HTMLDivElement>(null);

  const search = resolveItem(items, "search");
  const sponsor = resolveItem(items, "sponsor");
  const event = resolveItem(items, "event");
  const tier = resolveItem(items, "tier");
  const changed = resolveItem(items, "changed");

  useEffect(() => {
    if (!sponsorsOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        sponsorDropdownRef.current &&
        !sponsorDropdownRef.current.contains(e.target as Node)
      ) {
        setSponsorsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () =>
      document.removeEventListener("mousedown", handleClickOutside);
  }, [sponsorsOpen]);

  // Selected items first (so they're always visible when the panel opens),
  // then the rest. Both groups respect the inline search query.
  const filteredSponsorOptions = useMemo(() => {
    const opts = sponsorOptions ?? [];
    const selected = selectedSponsors ?? [];
    const selectedSet = new Set(selected);
    const q = searchQuery.trim().toLowerCase();
    const matches = (name: string) => !q || name.toLowerCase().includes(q);

    const selectedFiltered = selected.filter(matches);
    const othersFiltered = opts.filter(
      (name) => !selectedSet.has(name) && matches(name),
    );
    return [...selectedFiltered, ...othersFiltered];
  }, [sponsorOptions, searchQuery, selectedSponsors]);

  if (layout === "grouped-panel") {
    return (
      <div className="flex flex-wrap items-end gap-4">
        {!sponsor.hidden ? (
          <div className="w-full max-w-[420px] min-w-[240px]">
            <label className="text-sm font-medium text-muted-foreground block mb-1">
              {sponsor.label}
            </label>
            {sponsorOptions && selectedSponsors && onSelectedSponsorsChange ? (
              <div className="relative" ref={sponsorDropdownRef}>
                <Button
                  type="button"
                  variant="outline"
                  className={cn("w-full justify-between gap-2", sponsor.className)}
                  onClick={() => setSponsorsOpen((v) => !v)}
                >
                  {selectedSponsors.length === 0 ? (
                    <span className="text-muted-foreground">
                      {sponsor.placeholder}
                    </span>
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
            ) : !event.hidden ? (
              <select
                className={cn(
                  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm",
                  filterEvent === "all" ? "text-gray-500" : "text-foreground",
                  sponsor.className,
                  event.className,
                )}
                value={filterEvent}
                onChange={(e) => onEventChange(e.target.value)}
              >
                <option value="all">{sponsor.placeholder}</option>
                {events.map((evt) => (
                  <option key={String(evt.id)} value={String(evt.id)}>
                    {evt.name}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        ) : null}

        {!search.hidden ? (
          <div className="flex-1 min-w-[200px]">
            <label className="text-sm font-medium text-muted-foreground block mb-1">
              {search.label}
            </label>
            <Input
              placeholder={search.placeholder}
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className={search.className}
            />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      {!search.hidden && (
        <Input
          placeholder={search.placeholder}
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          className={cn("w-56", search.className)}
        />
      )}
      {!event.hidden && (
        <select
          className={cn(
            "rounded-md border border-input bg-background px-3 py-2 text-sm",
            event.className,
          )}
          value={filterEvent}
          onChange={(e) => onEventChange(e.target.value)}
        >
          <option value="all">{event.placeholder}</option>
          {events.map((evt) => (
            <option key={String(evt.id)} value={String(evt.id)}>
              {evt.name}
            </option>
          ))}
        </select>
      )}
      {!tier.hidden && (
        <select
          className={cn(
            "rounded-md border border-input bg-background px-3 py-2 text-sm",
            tier.className,
          )}
          value={filterTier}
          onChange={(e) => onTierChange(e.target.value)}
        >
          <option value="all">{tier.placeholder}</option>
          {uniqueTiers.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      )}
      {filterChanged !== undefined && onChangedChange && !changed.hidden && (
        <select
          className={cn(
            "rounded-md border border-input bg-background px-3 py-2 text-sm",
            changed.className,
          )}
          value={filterChanged}
          onChange={(e) => onChangedChange(e.target.value)}
        >
          <option value="all">{changed.placeholder}</option>
          <option value="changed">Changed Only</option>
          <option value="unchanged">Unchanged Only</option>
        </select>
      )}
    </div>
  );
}
