import {
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Clock,
  Equal,
  Sparkles,
  Undo2,
  UserMinus,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { TrendStatus } from "./types";

// Every status shows an icon and a label, never colour alone
export const STATUS_META: Record<
  TrendStatus,
  { label: string; icon: LucideIcon; className: string; hint: string }
> = {
  new: {
    label: "New",
    icon: Sparkles,
    className: "border-green-200 bg-green-50 text-green-800",
    hint: "Sponsoring this year, never seen in earlier editions",
  },
  returning: {
    label: "Returning",
    icon: Undo2,
    className: "border-teal-200 bg-teal-50 text-teal-800",
    hint: "Back after skipping the previous edition",
  },
  upgraded: {
    label: "Upgraded",
    icon: ArrowUp,
    className: "border-blue-200 bg-blue-50 text-blue-800",
    hint: "Higher tier than the previous edition",
  },
  downgraded: {
    label: "Downgraded",
    icon: ArrowDown,
    className: "border-amber-200 bg-amber-50 text-amber-800",
    hint: "Lower tier than the previous edition",
  },
  changed: {
    label: "Tier changed",
    icon: ArrowRightLeft,
    className: "border-slate-200 bg-slate-50 text-slate-700",
    hint: "Different tier, but at least one tier has no rank (set ranks in Settings → Sponsor Tiers)",
  },
  retained: {
    label: "Retained",
    icon: Equal,
    className: "border-gray-200 bg-white text-gray-700",
    hint: "Same tier as the previous edition",
  },
  lost: {
    label: "Lost",
    icon: UserMinus,
    className: "border-red-200 bg-red-50 text-red-800",
    hint: "Sponsored the previous edition, not this one",
  },
  pending: {
    label: "Not confirmed",
    icon: Clock,
    className: "border-dashed border-gray-300 bg-white text-gray-600",
    hint: "Sponsored the previous edition and isn't listed yet; this edition hasn't started, so the list may still grow",
  },
};

export const STATUS_ORDER: TrendStatus[] = [
  "new",
  "returning",
  "upgraded",
  "downgraded",
  "changed",
  "retained",
  "lost",
  "pending",
];

export function StatusBadge({
  status,
  className,
}: {
  status: TrendStatus;
  className?: string;
}) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  return (
    <Badge
      variant="outline"
      className={cn(
        "gap-1 whitespace-nowrap font-medium",
        meta.className,
        className,
      )}
      title={meta.hint}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {meta.label}
    </Badge>
  );
}

const compactCurrency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});

export const formatMoney = (n: number) => compactCurrency.format(n);

export function formatDelta(n: number | null, money = false): string | null {
  if (n === null) return null;
  if (n === 0) return "no change";
  const abs = money ? formatMoney(Math.abs(n)) : Math.abs(n).toLocaleString();
  return `${n > 0 ? "+" : "−"}${abs}`;
}

export const eventStatusColors: Record<string, string> = {
  Active: "bg-green-100 text-green-800 border-green-200",
  Upcoming: "bg-blue-100 text-blue-800 border-blue-200",
  Completed: "bg-gray-100 text-gray-800 border-gray-200",
};

/** Error text from a failed API response */
export async function apiError(
  res: Response,
  fallback: string,
): Promise<string> {
  const body = await res.json().catch(() => ({}));
  return body?.error || fallback;
}
