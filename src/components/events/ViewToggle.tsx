"use client";

import { Button } from "@/components/ui/button";
import { LayoutGrid, List } from "lucide-react";
import { cn } from "@/lib/utils";
import { ViewMode } from "./types";

interface ViewToggleProps {
  view: ViewMode;
  onChange: (view: ViewMode) => void;
}

export function ViewToggle({ view, onChange }: ViewToggleProps) {
  return (
    <div className="flex h-9 items-center overflow-hidden rounded-md border bg-background">
    
      <Button
        type="button"
        variant="ghost"
        size="icon"
        title="Grid view"
        className={cn(
          "h-9 w-9 rounded-none transition-colors",
          view === "grid" && "bg-muted text-foreground"
        )}
        onClick={() => onChange("grid")}
      >
        <LayoutGrid className="h-4 w-4" />
      </Button>
        <Button
        type="button"
        variant="ghost"
        size="icon"
        title="List view"
        className={cn(
          "h-9 w-9 rounded-none border-r transition-colors",
          view === "list" && "bg-muted text-foreground"
        )}
        onClick={() => onChange("list")}
      >
        <List className="h-4 w-4" />
      </Button>
    </div>
  );
}
