"use client";

import { useParams } from "next/navigation";
import { AdminOnly } from "@/components/trends/AdminOnly";
import { SeriesTrendsView } from "@/components/trends/SeriesTrendsView";

export default function SeriesTrendsPage() {
  const { id } = useParams<{ id: string }>();
  const seriesId = Number(id);
  return (
    <AdminOnly>
      {Number.isInteger(seriesId) && seriesId > 0 ? (
        <SeriesTrendsView key={seriesId} seriesId={seriesId} />
      ) : (
        <div className="p-6 text-sm text-destructive">Series not found</div>
      )}
    </AdminOnly>
  );
}
