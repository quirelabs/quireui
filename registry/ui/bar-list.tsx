"use client";

import { ArrowDownRightIcon, ArrowUpRightIcon } from "@phosphor-icons/react/ssr";
import { type ComponentProps, type ReactNode, useState } from "react";
import { cn } from "@/registry/lib/cn";
import { ScrollArea } from "@/registry/ui/scroll-area";
import { Skeleton, SkeletonText } from "@/registry/ui/skeleton";

export type BarListItem = {
  /** The row's name, like "/pricing" or "Google". Unique within the list. */
  name: string;
  /** The count or amount the bar shows. */
  value: number;
  /** A small icon or flag before the name. */
  icon?: ReactNode;
  /** Makes the row a link. */
  href?: string;
  /** The value in the period before, for a change beside the value. */
  previous?: number;
};

/** Options for `Intl.NumberFormat`, or your own function. */
export type BarListFormat = Intl.NumberFormatOptions | ((value: number) => string);

export type BarListLabels = {
  noData: string;
  /** The button that shows every row. */
  more: (count: number) => string;
  less: string;
  up: string;
  down: string;
};

const defaultLabels: BarListLabels = {
  noData: "No data",
  more: (count) => `Show all ${count}`,
  less: "Show fewer",
  up: "Up",
  down: "Down",
};

export type BarListProps = Omit<ComponentProps<"div">, "onSelect"> & {
  /** Names the list for screen readers, like "Top pages". */
  label: string;
  /** The rows, in any order; they are sorted by `sort`. */
  items: BarListItem[];
  /** How values read. */
  format?: BarListFormat;
  /** Passed to `Intl.NumberFormat`. Defaults to en-US. */
  locale?: string;
  /** Largest first, smallest first, or as given. Defaults to descending. */
  sort?: "descending" | "ascending" | "none";
  /** Shows this many rows, with a button for the rest. Defaults to all. */
  limit?: number;
  /**
   * Shows this many rows and scrolls the rest, with a frosted edge while more is below. Half of the
   * next row peeks out under it. Keeps lists side by side the same height.
   */
  rows?: number;
  /** Adds each row's share of the total, like 38%. */
  share?: boolean;
  /** Called with a row's name when it is chosen, to filter the page by it. Rows become buttons. */
  onSelect?: (name: string) => void;
  /** The chosen row's name, marked in the list. */
  selected?: string | null;
  /** The bars' colour. Defaults to a quiet grey, so the numbers stay the loudest thing. */
  color?: string;
  /** Holds the rows' places with placeholders while they load. */
  loading?: boolean;
  /** Replaces the list's words, for other languages. */
  labels?: Partial<BarListLabels>;
};

/**
 * A ranked list with a bar behind each name, like top pages or sources. Rows can link, filter the
 * page, show their share, and say how they changed since the period before.
 */
export function BarList({
  label,
  items,
  format,
  locale = "en-US",
  sort = "descending",
  limit,
  rows: visible,
  share = false,
  onSelect,
  selected = null,
  color,
  loading = false,
  labels: customLabels,
  className,
  ...props
}: BarListProps) {
  const labels = { ...defaultLabels, ...customLabels };
  const [open, setOpen] = useState(false);
  const text = (value: number) =>
    typeof format === "function" ? format(value) : new Intl.NumberFormat(locale, format).format(value);
  const percent = (value: number) => new Intl.NumberFormat(locale, { style: "percent" }).format(value);

  const sorted =
    sort === "none"
      ? items
      : [...items].sort((a, b) => (sort === "descending" ? b.value - a.value : a.value - b.value));
  const rows = limit && !open ? sorted.slice(0, limit) : sorted;
  const max = Math.max(0, ...items.map((item) => item.value));
  const total = items.reduce((sum, item) => sum + item.value, 0);

  if (loading) {
    return (
      <div data-slot="bar-list" aria-busy className={cn("flex flex-col gap-1", className)} {...props}>
        {Array.from({ length: limit ?? visible ?? 5 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholders never reorder
          <div key={i} className="flex h-(--qui-item-h) items-center gap-3">
            <Skeleton className="h-full rounded-[4px]" style={{ width: `${88 - i * 14}%` }} />
            <SkeletonText className="ml-auto w-10" />
          </div>
        ))}
      </div>
    );
  }

  if (!items.length) {
    return (
      <div
        data-slot="bar-list"
        className={cn("grid min-h-24 place-items-center text-(length:--qui-text) text-fg-subtle", className)}
        {...props}
      >
        {labels.noData}
      </div>
    );
  }

  const list = (
    <ul aria-label={label} className="flex flex-col gap-1">
      {rows.map((item) => {
        const change =
          item.previous === undefined || item.previous === 0 ? null : (item.value - item.previous) / item.previous;
        const chosen = selected === item.name;
        const content = (
          <>
            {/* The bar sits behind the name only, so the numbers line up in their own columns. */}
            <span className="relative flex min-w-0 flex-1 items-center gap-2 px-2">
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 rounded-[4px]"
                style={{
                  width: `${max ? (item.value / max) * 100 : 0}%`,
                  background: color ?? "var(--qui-surface-active)",
                }}
              />
              {item.icon && <span className="relative flex shrink-0 [&_svg]:size-4">{item.icon}</span>}
              <span className="relative truncate">{item.name}</span>
            </span>
            {change !== null && Math.abs(change) >= 0.005 && (
              <span
                className={cn(
                  "nums flex shrink-0 items-center gap-0.5 text-xs [&_svg]:size-3",
                  change > 0 ? "text-success" : "text-danger",
                )}
              >
                {change > 0 ? <ArrowUpRightIcon weight="bold" /> : <ArrowDownRightIcon weight="bold" />}
                <span className="sr-only">{change > 0 ? labels.up : labels.down}</span>
                {percent(Math.abs(change))}
              </span>
            )}
            <span className="nums w-16 shrink-0 text-right">{text(item.value)}</span>
            {share && (
              <span className="nums w-10 shrink-0 text-right text-fg-subtle">
                {total ? percent(item.value / total) : ""}
              </span>
            )}
          </>
        );
        const row = cn(
          "flex h-(--qui-item-h) w-full items-center gap-3 rounded-[4px] text-left text-(length:--qui-text)",
          chosen && "font-medium",
        );
        const interactive = cn(row, "focus-ring motion-control hover:bg-surface-hover");
        return (
          <li key={item.name} data-selected={chosen || undefined}>
            {onSelect ? (
              <button type="button" aria-pressed={chosen} onClick={() => onSelect(item.name)} className={interactive}>
                {content}
              </button>
            ) : item.href ? (
              <a href={item.href} className={interactive}>
                {content}
              </a>
            ) : (
              <div className={row}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );

  return (
    <div data-slot="bar-list" className={cn("flex flex-col gap-2", className)} {...props}>
      {visible && sorted.length > visible ? (
        <ScrollArea
          fade="glass"
          // The rows that fit, their gaps, half of the next row, and the padding below.
          style={{ maxHeight: `calc(${visible + 0.5} * var(--qui-item-h) + ${visible} * 0.25rem + 0.5rem)` }}
          // Padding inside, margin out: room for a focused row's ring without moving the list.
          className="-m-1"
          // The right side leaves the scroll bar its own lane, clear of the numbers.
          contentClassName="p-1 pr-3"
        >
          {list}
        </ScrollArea>
      ) : (
        list
      )}
      {limit !== undefined && sorted.length > limit && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="focus-ring motion-control self-start rounded-sm px-2 text-[calc(var(--qui-text)-0.0625rem)] text-fg-muted hover:text-fg"
        >
          {open ? labels.less : labels.more(sorted.length)}
        </button>
      )}
    </div>
  );
}
