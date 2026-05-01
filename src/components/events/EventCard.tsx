"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { MapPin, CalendarDays, Lock, BadgeCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { SubscribeEvent } from "./types";

interface EventCardProps {
  event: SubscribeEvent;
  isSelected: boolean;
  onCheck: (id: string | number) => void;
}

function formatDate(dateStr?: string) {
  if (!dateStr) return null;
  return new Date(dateStr).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function statusClasses(status: string) {
  if (status === "Active") return "bg-green-100 text-green-700 border-green-300";
  if (status === "Upcoming") return "bg-blue-100 text-blue-700 border-blue-300";
  return "bg-gray-100 text-gray-600 border-gray-300";
}

function statusLabel(status: string) {
  return status === "Completed" ? "Past" : status;
}

export function EventCard({ event, isSelected, onCheck }: EventCardProps) {
  const isUserEvent = !!event.isSubscribe;
  const start = formatDate(event.start_date);
  const end = formatDate(event.end_date);

  return (
    <Card
      className={cn(
        "relative flex flex-col border-2 transition-all duration-200 hover:shadow-md",
        isSelected ? "border-blue-500 bg-blue-50/40" : "border-border bg-card"
      )}
    >
      {/* Status badge — top-right */}
      <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
        {isUserEvent && (
          <BadgeCheck className="h-4 w-4 text-emerald-500 shrink-0" aria-label="Subscribed" />
        )}
        <Badge
          variant="outline"
          className={cn("text-xs font-medium", statusClasses(event.status))}
        >
          {statusLabel(event.status)}
        </Badge>
      </div>

      <CardContent className="flex flex-col gap-3 p-4">
        {/* Checkbox + name row */}
        <div className="flex items-start gap-2.5 pr-28">
          <Checkbox
            checked={isSelected}
            disabled={isUserEvent}
            onCheckedChange={() => onCheck(event.id)}
            className="mt-0.5 shrink-0"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-semibold text-sm leading-snug line-clamp-2">
                {event.name}
              </span>
              {isUserEvent && (
                <Lock className="h-3 w-3 text-muted-foreground shrink-0" />
              )}
            </div>
            {event.description && (
              <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                {event.description}
              </p>
            )}
          </div>
        </div>

        {/* Meta row */}
        <div className="flex flex-col gap-1.5 pl-7">
          {(start || end) && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5 shrink-0" />
              <span>
                {start ?? "—"}
                {end && start !== end ? ` – ${end}` : ""}
              </span>
            </div>
          )}
          {event.location && (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{event.location}</span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function EventCardSkeleton() {
  return (
    <Card className="border-2 border-border">
      <CardContent className="flex flex-col gap-3 p-4">
        <div className="flex items-start gap-2.5 pr-24">
          <Skeleton className="h-4 w-4 rounded mt-0.5 shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </div>
        <div className="pl-7 space-y-1.5">
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      </CardContent>
    </Card>
  );
}
