"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export interface SubscriberEventFilters {
  eventIds: number[];
  tier: string;
  changed: string;
  search: string;
  includePast: boolean;
  startDate: string;
  endDate: string;
}

const DEFAULT_LIMIT = 10;
const SEARCH_DEBOUNCE_MS = 500;

const parseEventIds = (raw: string | null): number[] => {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
};

const readFilters = (p: URLSearchParams): SubscriberEventFilters => ({
  eventIds: parseEventIds(p.get("eventIds")),
  tier: p.get("tier") || "",
  changed: p.get("changed") || "",
  search: p.get("search") || "",
  includePast: p.get("includePast") === "true",
  startDate: p.get("startDate") || "",
  endDate: p.get("endDate") || "",
});

interface UseEventFiltersOptions {
  defaultLimit?: number;
}

export function useEventFilters({
  defaultLimit = DEFAULT_LIMIT,
}: UseEventFiltersOptions = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const filters = useMemo(
    () => readFilters(new URLSearchParams(searchParams.toString())),
    [searchParams],
  );

  const page = Math.max(1, Number(searchParams.get("page") || 1));
  const limit = Number(searchParams.get("limit") || defaultLimit);

  // Local mirror of the search input so typing stays snappy; the URL is
  // updated after a debounce.
  const [searchDraft, setSearchDraft] = useState(filters.search);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSearchDraft(filters.search);
  }, [filters.search]);

  const writeParams = useCallback(
    (mutate: (p: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParams.toString());
      mutate(params);
      for (const [k, v] of Array.from(params.entries())) {
        if (!v) params.delete(k);
      }
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams],
  );

  const resetPage = (p: URLSearchParams) => p.set("page", "1");

  const setTier = useCallback(
    (value: string) => {
      writeParams((p) => {
        if (value) p.set("tier", value);
        else p.delete("tier");
        resetPage(p);
      });
    },
    [writeParams],
  );

  const setChanged = useCallback(
    (value: string) => {
      writeParams((p) => {
        if (value) p.set("changed", value);
        else p.delete("changed");
        resetPage(p);
      });
    },
    [writeParams],
  );

  const setIncludePast = useCallback(
    (value: boolean) => {
      writeParams((p) => {
        if (value) {
          p.set("includePast", "true");
        } else {
          // Turning the toggle off also clears the date range, since the
          // range UI is hidden in that state.
          p.delete("includePast");
          p.delete("startDate");
          p.delete("endDate");
        }
        resetPage(p);
      });
    },
    [writeParams],
  );

  const setStartDate = useCallback(
    (value: string) => {
      writeParams((p) => {
        if (value) p.set("startDate", value);
        else p.delete("startDate");
        resetPage(p);
      });
    },
    [writeParams],
  );

  const setEndDate = useCallback(
    (value: string) => {
      writeParams((p) => {
        if (value) p.set("endDate", value);
        else p.delete("endDate");
        resetPage(p);
      });
    },
    [writeParams],
  );

  const setEventIds = useCallback(
    (ids: number[]) => {
      writeParams((p) => {
        if (ids.length) p.set("eventIds", ids.join(","));
        else p.delete("eventIds");
        resetPage(p);
      });
    },
    [writeParams],
  );

  const toggleEventId = useCallback(
    (id: number) => {
      const next = filters.eventIds.includes(id)
        ? filters.eventIds.filter((x) => x !== id)
        : [...filters.eventIds, id];
      setEventIds(next);
    },
    [filters.eventIds, setEventIds],
  );

  const setSearch = useCallback(
    (value: string) => {
      writeParams((p) => {
        const v = value.trim();
        if (v) p.set("search", v);
        else p.delete("search");
        resetPage(p);
      });
    },
    [writeParams],
  );

  useEffect(() => {
    if (searchDraft.trim() === filters.search) return;
    const t = setTimeout(() => setSearch(searchDraft), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [searchDraft, filters.search, setSearch]);

  const setPage = useCallback(
    (newPage: number) => writeParams((p) => p.set("page", String(newPage))),
    [writeParams],
  );

  const setLimit = useCallback(
    (newLimit: number) =>
      writeParams((p) => {
        p.set("limit", String(newLimit));
        resetPage(p);
      }),
    [writeParams],
  );

  // Query string for the sponsors API. Empty values are stripped so the
  // backend only sees filters the user actually set.
  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    p.set("page", String(page));
    p.set("limit", String(limit));
    if (filters.tier) p.set("tier", filters.tier);
    if (filters.changed) p.set("changed", filters.changed);
    if (filters.search) p.set("search", filters.search);
    if (filters.eventIds.length) p.set("eventIds", filters.eventIds.join(","));
    // Always send the toggle state explicitly. When `false` the backend
    // should restrict results to status in (Active, Upcoming); when `true`
    // it includes Completed as well.
    p.set("includePast", filters.includePast ? "true" : "false");
    // Date range only applies while past events are included.
    if (filters.includePast && filters.startDate)
      p.set("startDate", filters.startDate);
    if (filters.includePast && filters.endDate)
      p.set("endDate", filters.endDate);
    return p.toString();
  }, [page, limit, filters]);

  return {
    filters,
    searchDraft,
    setSearchDraft,
    setTier,
    setChanged,
    setIncludePast,
    setEventIds,
    toggleEventId,
    setStartDate,
    setEndDate,
    page,
    limit,
    setPage,
    setLimit,
    queryString,
  };
}
