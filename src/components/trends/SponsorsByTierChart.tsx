"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SeriesTrends } from "./types";

// Ordinal blue ramp (validated: monotone lightness, light end ≥ 2:1 on white).
// Highest-ranked tier gets the darkest step; unranked tiers fold into "Other" (neutral gray).
const RAMP = ["#0e3d7e", "#1b64be", "#257de0", "#519ced", "#84b9f3"];
const OTHER_COLOR = "#b4b4b4";
const OTHER = "Other";

function rampFor(count: number): string[] {
  if (count <= RAMP.length) return RAMP.slice(0, count);
  // More tiers than steps: spread evenly over the ramp ends
  return Array.from(
    { length: count },
    (_, i) => RAMP[Math.round((i * (RAMP.length - 1)) / (count - 1))],
  );
}

interface Props {
  trends: SeriesTrends;
  highlightYear?: number | null;
}

export function SponsorsByTierChart({ trends, highlightYear }: Props) {
  const ranked = trends.tiers.filter((t) => t.rank != null).map((t) => t.name);
  const rankedSet = new Set(ranked);
  const colors = rampFor(ranked.length);

  const rows = trends.years.map((y) => {
    const row: Record<string, number | string> = { year: String(y.year) };
    let other = 0;
    for (const [tier, n] of Object.entries(y.tier_counts)) {
      if (rankedSet.has(tier)) row[tier] = n;
      else other += n;
    }
    row[OTHER] = other;
    row.total = y.sponsor_count;
    return row;
  });

  // Only tiers that appear somewhere get a legend entry
  const series = [...ranked, OTHER].filter((name) =>
    rows.some((r) => Number(r[name] ?? 0) > 0),
  );
  const colorOf = (name: string) =>
    name === OTHER ? OTHER_COLOR : colors[ranked.indexOf(name)];

  if (series.length === 0) {
    return (
      <div className="flex h-[260px] items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">
        No sponsors scraped for any edition yet.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Legend: highest tier first, text in text colour, swatch carries identity */}
      <ul
        className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
        aria-label="Tiers"
      >
        {series.map((name) => (
          <li key={name} className="flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm"
              style={{ background: colorOf(name) }}
              aria-hidden
            />
            {name === OTHER ? "Other / unranked tier" : name}
          </li>
        ))}
      </ul>

      <div className="h-[260px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={rows}
            margin={{ top: 8, right: 8, bottom: 0, left: -12 }}
            barCategoryGap="30%"
          >
            <CartesianGrid vertical={false} stroke="#ececec" />
            <XAxis
              dataKey="year"
              tickLine={false}
              axisLine={{ stroke: "#d4d4d4" }}
              tick={({ x, y, payload }) => (
                <text
                  x={x}
                  y={Number(y) + 12}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={
                    String(highlightYear) === payload.value ? 600 : 400
                  }
                  fill={
                    String(highlightYear) === payload.value
                      ? "#191919"
                      : "#666666"
                  }
                >
                  {payload.value}
                </text>
              )}
            />
            <YAxis
              allowDecimals={false}
              tickLine={false}
              axisLine={false}
              tick={{ fontSize: 12, fill: "#666666" }}
            />
            <Tooltip
              cursor={{ fill: "rgba(0,0,0,0.04)" }}
              content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0].payload as Record<
                  string,
                  number | string
                >;
                return (
                  <div className="rounded-md border bg-background px-3 py-2 text-xs shadow-md">
                    <p className="mb-1 font-semibold text-foreground">
                      {label}: {row.total} sponsors
                    </p>
                    {[...series].map((name) => {
                      const n = Number(row[name] ?? 0);
                      if (!n) return null;
                      return (
                        <p
                          key={name}
                          className="flex items-center gap-1.5 text-muted-foreground"
                        >
                          <span
                            className="inline-block h-2 w-2 rounded-sm"
                            style={{ background: colorOf(name) }}
                            aria-hidden
                          />
                          <span className="text-foreground">
                            {name === OTHER ? "Other" : name}
                          </span>
                          <span className="ml-auto pl-3 tabular-nums text-foreground">
                            {n}
                          </span>
                        </p>
                      );
                    })}
                  </div>
                );
              }}
            />
            {/* Bottom of the stack = highest tier; 2px white stroke = gap between segments */}
            {series.map((name) => (
              <Bar
                key={name}
                dataKey={name}
                stackId="tiers"
                fill={colorOf(name)}
                stroke="#ffffff"
                strokeWidth={2}
                maxBarSize={56}
                isAnimationActive={false}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
