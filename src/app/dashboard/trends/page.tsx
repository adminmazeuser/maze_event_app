"use client";

import { AdminOnly } from "@/components/trends/AdminOnly";
import { SeriesListView } from "@/components/trends/SeriesListView";

export default function TrendsPage() {
  return (
    <AdminOnly>
      <SeriesListView />
    </AdminOnly>
  );
}
