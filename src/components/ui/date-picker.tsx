"use client";

import * as React from "react";
import { format, isValid, parse } from "date-fns";
import { CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import { type CaptionProps, useDayPicker, useNavigation } from "react-day-picker";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const VALUE_FORMAT = "yyyy-MM-dd";

/** "YYYY-MM-DD" → a local Date (no time-zone shift), or undefined. */
function toDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const date = parse(value, VALUE_FORMAT, new Date());
  return isValid(date) ? date : undefined;
}

const MONTHS = Array.from({ length: 12 }, (_, i) => format(new Date(2000, i, 1), "MMMM"));

/**
 * Calendar header: ‹ [Month ▾] [Year ▾] ›. The month and year lists are the
 * app's own dropdowns (not the browser's <select>), so they always open BELOW
 * the header and scroll inside a fixed-height list, with the current value
 * scrolled into view.
 */
function PickerCaption({ displayMonth }: CaptionProps) {
  const { goToMonth, nextMonth, previousMonth } = useNavigation();
  const { fromDate, toDate } = useDayPicker();
  const month = displayMonth.getMonth();
  const year = displayMonth.getFullYear();
  const firstYear = fromDate?.getFullYear() ?? year - 10;
  const lastYear = toDate?.getFullYear() ?? year + 10;
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i);

  // Month m of year y, moved inside the allowed range
  const goTo = (y: number, m: number) => {
    let target = new Date(y, m, 1);
    if (fromDate && target < new Date(fromDate.getFullYear(), fromDate.getMonth(), 1)) {
      target = new Date(fromDate.getFullYear(), fromDate.getMonth(), 1);
    }
    if (toDate && target > toDate) target = new Date(toDate.getFullYear(), toDate.getMonth(), 1);
    goToMonth(target);
  };
  const monthOutOfRange = (m: number) =>
    (fromDate !== undefined && new Date(year, m + 1, 0) < fromDate) ||
    (toDate !== undefined && new Date(year, m, 1) > toDate);

  const listProps = {
    position: "popper" as const,
    side: "bottom" as const,
    align: "start" as const,
    avoidCollisions: false,
    className: "max-h-60",
  };

  return (
    <div className="flex items-center justify-between gap-1 pb-1">
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="h-7 w-7"
        disabled={!previousMonth}
        onClick={() => previousMonth && goToMonth(previousMonth)}
        aria-label="Previous month"
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <div className="flex items-center gap-1">
        <Select value={String(month)} onValueChange={(m) => goTo(year, Number(m))}>
          <SelectTrigger className="h-8 w-[7.5rem] text-sm font-medium" aria-label="Month">
            <SelectValue />
          </SelectTrigger>
          <SelectContent {...listProps}>
            {MONTHS.map((name, m) => (
              <SelectItem key={name} value={String(m)} disabled={monthOutOfRange(m)}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={String(year)} onValueChange={(y) => goTo(Number(y), month)}>
          <SelectTrigger className="h-8 w-[5.25rem] text-sm font-medium" aria-label="Year">
            <SelectValue />
          </SelectTrigger>
          <SelectContent {...listProps}>
            {years.map((y) => (
              <SelectItem key={y} value={String(y)}>
                {y}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="h-7 w-7"
        disabled={!nextMonth}
        onClick={() => nextMonth && goToMonth(nextMonth)}
        aria-label="Next month"
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}

export interface DatePickerProps {
  /** The date as "YYYY-MM-DD", or "" for none. */
  value: string;
  /** Called with "YYYY-MM-DD", or "" when cleared. */
  onChange: (value: string) => void;
  /** Days before this "YYYY-MM-DD" date cannot be picked. */
  minDate?: string;
  /** Month to show when nothing is picked yet ("YYYY-MM-DD"). */
  defaultMonth?: string;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}

/**
 * A date field that opens a calendar: month and year dropdowns plus
 * previous/next arrows, "Today" and "Clear" shortcuts. Works with the same
 * "YYYY-MM-DD" strings as <input type="date">, so it can replace one.
 */
export function DatePicker({
  value,
  onChange,
  minDate,
  defaultMonth,
  placeholder = "Pick a date",
  disabled,
  id,
  className,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);
  const selected = toDate(value);
  const min = toDate(minDate);
  const today = new Date();
  const todayValue = format(today, VALUE_FORMAT);
  const todayAllowed = !minDate || todayValue >= minDate;
  const year = today.getFullYear();

  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          className={cn(
            "w-full justify-start text-left font-normal",
            !selected && "text-muted-foreground",
            className,
          )}
        >
          <CalendarIcon className="mr-2 h-4 w-4 shrink-0 opacity-70" />
          {selected ? format(selected, "EEE, dd MMM yyyy") : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          onSelect={(date) => date && pick(format(date, VALUE_FORMAT))}
          defaultMonth={selected ?? min ?? toDate(defaultMonth)}
          disabled={min ? { before: min } : undefined}
          fromYear={Math.min(year - 10, selected?.getFullYear() ?? year)}
          toYear={Math.max(year + 10, selected?.getFullYear() ?? year)}
          initialFocus
          components={{ Caption: PickerCaption }}
        />
        <div className="flex items-center justify-between border-t px-3 py-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!todayAllowed}
            onClick={() => pick(todayValue)}
          >
            Today
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!value}
            onClick={() => pick("")}
          >
            Clear
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
