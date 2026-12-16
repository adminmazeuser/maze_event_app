"use client";

import { useQuery } from "@tanstack/react-query";
import type { Subscriber } from "@/lib/services/users";

export const AUTH_USERS_QUERY_KEY = ["auth-users"] as const;

/**
 * The user list from /api/auth/users (Kaman admin API + event counts).
 * Shared by the Dashboard and Subscribers pages through the React Query
 * cache, so moving between them doesn't fetch it again (fresh for 30s,
 * see components/providers.tsx). On failure it returns an empty list, as
 * both pages did before.
 */
export function useAuthUsers() {
  return useQuery<Subscriber[]>({
    queryKey: AUTH_USERS_QUERY_KEY,
    queryFn: async () => {
      try {
        const res = await fetch("/api/auth/users");
        if (!res.ok) throw new Error("Failed to fetch users");
        const data = await res.json();
        return Array.isArray(data) ? data : data?.users || data?.data || [];
      } catch (error) {
        console.error("Failed to load subscribers:", error);
        return [];
      }
    },
  });
}
