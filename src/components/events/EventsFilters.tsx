"use client";

import { Input } from "@/components/ui/input";

interface EventsFiltersProps {
  filterStatus: string;
  onStatusChange: (v: string) => void;
  searchQuery: string;
  onSearchChange: (v: string) => void;
}

export function EventsFilters({
  filterStatus,
  onStatusChange,
  searchQuery,
  onSearchChange,
}: EventsFiltersProps) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <select
        className="rounded-md border border-input bg-background px-3 py-2 text-sm min-w-[150px]"
        value={filterStatus}
        onChange={(e) => onStatusChange(e.target.value)}
      >
        <option value="all">All Status</option>
        <option value="Active">Active</option>
        <option value="Upcoming">Upcoming</option>
        <option value="Completed">Completed</option>
      </select>
      <Input
        placeholder="Search by event name or location..."
        value={searchQuery}
        onChange={(e) => onSearchChange(e.target.value)}
        className="flex-1 min-w-[300px]"
      />
    </div>
  );
}
