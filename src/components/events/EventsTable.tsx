"use client";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { BadgeCheck, CalendarDays, Lock, MapPin } from "lucide-react";
import { cn } from "@/lib/utils";
import { SubscribeEvent } from "./types";
import { EventPagination } from "./EventPagination";

interface EventsTableProps {
  events: SubscribeEvent[];
  selected: Set<string | number>;
  onCheck: (id: string | number) => void;
  loading?: boolean;
  page: number;
  totalPages: number;
  totalItems?: number;
  itemsPerPage?: number;
  onPageChange: (page: number) => void;
}

function formatDate(dateStr?: string) {
  if (!dateStr) return "—";
  return dateStr.slice(0, 10); // YYYY-MM-DD
}

function StatusBadge({ status }: { status: string }) {
  const label = status === "Completed" ? "Past" : status;
  const cls =
    status === "Active"
      ? "bg-green-100 text-green-700 border-green-300"
      : status === "Upcoming"
      ? "bg-blue-100 text-blue-700 border-blue-300"
      : "bg-gray-100 text-gray-600 border-gray-300";

  return (
    <Badge variant="outline" className={cn("text-xs font-medium whitespace-nowrap", cls)}>
      {label}
    </Badge>
  );
}

function TableRowSkeleton() {
  return (
    <TableRow>
      <TableCell>
        <div className="space-y-1.5">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-56" />
        </div>
      </TableCell>
      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
      <TableCell><Skeleton className="h-4 w-20" /></TableCell>
      <TableCell><Skeleton className="h-4 w-20" /></TableCell>
      <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
      <TableCell><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
      <TableCell className="text-center"><Skeleton className="h-4 w-4 rounded mx-auto" /></TableCell>
    </TableRow>
  );
}

function EmptyState() {
  return (
    <TableRow>
      <TableCell colSpan={7} className="py-20 text-center">
        <div className="flex flex-col items-center gap-2 text-muted-foreground">
          <CalendarDays className="h-10 w-10 opacity-25" />
          <p className="text-sm font-medium">No events found</p>
          <p className="text-xs opacity-70">Try adjusting your search or filters.</p>
        </div>
      </TableCell>
    </TableRow>
  );
}

export function EventsTable({
  events,
  selected,
  onCheck,
  loading,
  page,
  totalPages,
  totalItems,
  itemsPerPage,
  onPageChange,
}: EventsTableProps) {
  return (
    <div className="space-y-4">
      <div className="rounded-lg border overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="text-left font-semibold text-foreground w-10"></TableHead>
                <TableHead className="text-left w-72 font-semibold text-foreground">Event</TableHead>
                <TableHead className="text-right font-semibold text-foreground whitespace-nowrap">Start Date</TableHead>
                <TableHead className="text-right font-semibold text-foreground">Location</TableHead>
                <TableHead className="text-right font-semibold text-foreground">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => <TableRowSkeleton key={i} />)
              ) : events.length === 0 ? (
                <EmptyState />
              ) : (
                events.map((event) => {
                  const isUserEvent = !!event.isSubscribe;
                  const isChecked = selected.has(event.id);

                  return (
                    <TableRow
                      key={event.id}
                      className={cn(
                        "transition-colors",
                        isChecked && !isUserEvent && "bg-blue-50/50 hover:bg-blue-50/70"
                      )}
                    >
                      <TableCell className="text-left">
                        <Checkbox
                          checked={isChecked}
                          disabled={isUserEvent}
                          onCheckedChange={() => onCheck(event.id)}
                        />
                      </TableCell>
                      {/* Event name + description */}
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-sm leading-snug">
                              {event.name}
                            </span>
                            {isUserEvent && (
                              <Lock className="h-3 w-3 text-muted-foreground shrink-0" />
                            )}
                          </div>
                          {event.description && (
                            <span className="text-xs text-muted-foreground line-clamp-1 max-w-xs">
                              {event.description}
                            </span>
                          )}
                        </div>
                      </TableCell>

                      {/* Start Date */}
                      <TableCell className="text-right text-sm text-muted-foreground whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                          {formatDate(event.start_date)}
                        </div>
                      </TableCell>

                      {/* Location */}
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5 text-sm text-muted-foreground">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="whitespace-nowrap">{event.location || "—"}</span>
                        </div>
                      </TableCell>

                      {/* Status */}
                      <TableCell className="text-right">
                        <div className="flex justify-end">
                          <StatusBadge status={event.status} />
                        </div>
                      </TableCell>

                 
                     
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      <EventPagination
        page={page}
        totalPages={totalPages}
        totalItems={totalItems}
        itemsPerPage={itemsPerPage}
        onPageChange={onPageChange}
      />
    </div>
  );
}
