"use client";

import { Button } from "@/components/ui/button";
import { RefreshCw, Loader2, Plus } from "lucide-react";

interface EventsHeaderProps {
  onRefresh: () => void;
  refreshing: boolean;
  onAddEvent: () => void;
}

export function EventsHeader({ onRefresh, refreshing, onAddEvent }: EventsHeaderProps) {
  return (
  <div className="flex items-start justify-between w-full">
  {/* Left Side */}
  <div>
    <h1 className="text-3xl font-bold tracking-tight">Events</h1>
    <p className="text-muted-foreground">
      Manage your events and their sponsor portal links.2
    </p>
  </div>

  {/* Right Side */}
  <div className="flex items-center gap-2">
    <Button variant="outline" onClick={onRefresh} disabled={refreshing}>
      {refreshing ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <RefreshCw className="h-4 w-4" />
      )}
    </Button>

    <Button onClick={onAddEvent}>
      <Plus className="h-4 w-4 mr-2" />
      Add Event
    </Button>
  </div>
</div>
  );
}
