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
    <div className="flex items-center justify-between">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Events</h1>
        <p className="text-muted-foreground text-sm mt-0.5">
          Manage your events and their sponsor portal links.
        </p>
      </div>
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
