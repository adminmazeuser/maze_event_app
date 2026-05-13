"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { ChevronDown, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { fetchWithAuth } from "@/lib/utils";

export interface EventOption {
  id: number;
  name: string;
  status?: string | null;
}

interface EventsListResponse {
  data: EventOption[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

interface EventsMultiSelectProps {
  selectedIds: number[];
  onChange: (ids: number[]) => void;
  includePast: boolean;
  /**
   * Endpoint returning paginated [{ id, name, status }].
   * Expected to honor `page`, `limit`, `search`, `includePast` query params
   * and respond with the standard `{ data, pagination }` envelope.
   */
  endpoint?: string;
  pageSize?: number;
  className?: string;
}

const DEFAULT_PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;
const SCROLL_FETCH_THRESHOLD_PX = 80;

export function EventsMultiSelect({
  selectedIds,
  onChange,
  includePast,
  endpoint = "/api/events/list",
  pageSize = DEFAULT_PAGE_SIZE,
  className,
}: EventsMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [search]);

  const {
    data,
    isLoading,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    isError,
  } = useInfiniteQuery<EventsListResponse>({
    queryKey: ["subscriber-events-list", { includePast, debouncedSearch, pageSize, endpoint }],
    enabled: open,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams();
      params.set("page", String(pageParam));
      params.set("limit", String(pageSize));
      // Always send the toggle state — `false` means the backend should
      // only return Active + Upcoming events.
      params.set("includePast", includePast ? "true" : "false");
      if (debouncedSearch) params.set("search", debouncedSearch);
      const res = await fetchWithAuth(`${endpoint}?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to load events");
      return res.json();
    },
    getNextPageParam: (last) => {
      if (!last?.pagination) return undefined;
      const { page, totalPages } = last.pagination;
      return page < totalPages ? page + 1 : undefined;
    },
  });

  const events = useMemo(
    () => data?.pages.flatMap((p) => p.data) ?? [],
    [data],
  );

  const selectedEventMap = useMemo(() => {
    const map = new Map<number, EventOption>();
    for (const evt of events) map.set(evt.id, evt);
    return map;
  }, [events]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;
    if (
      el.scrollHeight - el.scrollTop - el.clientHeight <
      SCROLL_FETCH_THRESHOLD_PX
    ) {
      fetchNextPage();
    }
  };

  const toggle = (id: number) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  const triggerLabel = useMemo(() => {
    if (selectedIds.length === 0) return "All Events";
    if (selectedIds.length === 1) {
      const only = selectedEventMap.get(selectedIds[0]);
      return only?.name ?? "1 event";
    }
    return `${selectedIds.length} events selected`;
  }, [selectedIds, selectedEventMap]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={`h-9 min-w-[200px] justify-between gap-2 text-sm font-normal ${className ?? ""}`}
        >
          <span
            className={
              selectedIds.length ? "truncate text-foreground" : "text-muted-foreground"
            }
          >
            {triggerLabel}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>

      <PopoverContent className="w-[280px] p-0" align="start">
        <div className="border-b p-2">
          <div className="relative">
            <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search events..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-7 text-sm"
            />
          </div>
        </div>

        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="max-h-[260px] overflow-y-auto py-1"
        >
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading events…
            </div>
          ) : isError ? (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              Failed to load events
            </p>
          ) : events.length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-muted-foreground">
              No events found
            </p>
          ) : (
            <>
              {events.map((evt) => {
                const checked = selectedIds.includes(evt.id);
                return (
                  <label
                    key={evt.id}
                    className="flex cursor-pointer items-center gap-2 px-2 py-1.5 hover:bg-muted/50"
                  >
                    <Checkbox
                      checked={checked}
                      onCheckedChange={() => toggle(evt.id)}
                      aria-label={`Select ${evt.name}`}
                    />
                    <span className="flex-1 truncate text-sm">{evt.name}</span>
                    {evt.status && (
                      <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                        {evt.status}
                      </span>
                    )}
                  </label>
                );
              })}
              {isFetchingNextPage && (
                <div className="flex items-center justify-center gap-2 py-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Loading more…
                </div>
              )}
            </>
          )}
        </div>

        {selectedIds.length > 0 && (
          <div className="border-t p-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChange([])}
              className="h-7 w-full text-xs"
            >
              Clear selection
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
