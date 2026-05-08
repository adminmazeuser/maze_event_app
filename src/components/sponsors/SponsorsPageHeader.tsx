"use client";

import { Button } from "@/components/ui/button";
import { LayoutList, TableIcon } from "lucide-react";

interface SponsorsPageHeaderProps {
  title?: string;
  description?: string;
  view: "grouped" | "table";
  onViewChange: (view: "grouped" | "table") => void;
}

export function SponsorsPageHeader({
  title = "Sponsors",
  description,
  view,
  onViewChange,
}: SponsorsPageHeaderProps) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <h1 className="text-2xl font-bold text-foreground">{title}</h1>
        {description && (
          <p className="text-muted-foreground text-sm mt-0.5">{description}</p>
        )}
      </div>
      {/* <div className="flex items-center gap-1 rounded-lg border bg-muted p-1">
        <Button
          variant={view === "grouped" ? "default" : "ghost"}
          size="sm"
          onClick={() => onViewChange("grouped")}
          className="gap-1.5"
        >
          <LayoutList className="h-4 w-4" />
          Grouped
        </Button>
        <Button
          variant={view === "table" ? "default" : "ghost"}
          size="sm"
          onClick={() => onViewChange("table")}
          className="gap-1.5"
        >
          <TableIcon className="h-4 w-4" />
          Table
        </Button>
      </div> */}
    </div>
  );
}
