"use client";

import {
  ArrowDownRightIcon,
  ArrowSquareOutIcon,
  ArrowUpRightIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react/ssr";
import { type ComponentProps, type CSSProperties, type ReactNode, useState } from "react";
import { useArrive } from "@/registry/lib/arrive";
import { cn } from "@/registry/lib/cn";
import { Input } from "@/registry/ui/input";
import { ScrollArea } from "@/registry/ui/scroll-area";
import { Skeleton, SkeletonText } from "@/registry/ui/skeleton";

export type BarListItem = {
  /** The row's name, like "/pricing" or "Google". Unique within the list. */
  name: string;
  /** The count or amount the bar shows. */
  value: number;
  /** A small icon or flag before the name. */
  icon?: ReactNode;
  /** Makes the row a link. With `onSelect` on the list, the row filters and a link icon opens this. */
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
  /** The search field's name and placeholder. */
  search: string;
  /** Shown when a search matches no row. */
  noMatches: (query: string) => string;
  /** The link icon on a row that also filters. */
  open: (name: string) => string;
};

const DEFAULT_ROWS = 8; // enough for a top list at a glance; longer ones scroll

const defaultLabels: BarListLabels = {
  noData: "No data",
  more: (count) => `Show all ${count}`,
  less: "Show fewer",
  up: "Up",
  down: "Down",
  search: "Search",
  noMatches: (query) => `Nothing matches "${query}"`,
  open: (name) => `Open ${name}`,
};

/** The words above the columns, like `{ name: "Page", value: "Visitors" }`. */
export type BarListHeadings = { name: string; value: string; share?: string };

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
  /** Shows this many rows with a button for the rest, so the page grows instead of the list scrolling. */
  limit?: number;
  /**
   * Shows this many rows and scrolls the rest, with a frosted edge while more is below. Half of the
   * next row peeks out under it, and lists side by side stay the same height. Defaults to 8; `false` shows every row.
   */
  rows?: number | false;
  /** Adds each row's share of the total, like 38%. */
  share?: boolean;
  /** Names the columns above the rows, so it is clear what the numbers count. */
  headings?: BarListHeadings;
  /** A field above the rows that narrows them by name, for long lists. */
  search?: boolean;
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
  rows: rowsShown = DEFAULT_ROWS,
  share = false,
  headings,
  search = false,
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
  const [query, setQuery] = useState("");
  // Rows arrive one after another when the list first scrolls into view, all within a breath.
  const { ref: arriveRef, arriving } = useArrive<HTMLDivElement>();
  const arriveDelay = (rank: number) => ({ "--arrive-delay": `${Math.min(rank, 8) * 20}ms` }) as CSSProperties;
  // `limit` and scrolling are two answers to one question; with `limit` the list does not scroll.
  const visible = limit === undefined && rowsShown !== false ? rowsShown : undefined;
  const text = (value: number) =>
    typeof format === "function" ? format(value) : new Intl.NumberFormat(locale, format).format(value);
  const percent = (value: number) => new Intl.NumberFormat(locale, { style: "percent" }).format(value);

  const sorted =
    sort === "none"
      ? items
      : [...items].sort((a, b) => (sort === "descending" ? b.value - a.value : a.value - b.value));
  // Searching narrows the rows; bars and shares stay measured against the whole list.
  const needle = query.trim().toLocaleLowerCase(locale);
  const found = needle ? sorted.filter((item) => item.name.toLocaleLowerCase(locale).includes(needle)) : sorted;
  const rows = limit && !open ? found.slice(0, limit) : found;
  const max = Math.max(0, ...items.map((item) => item.value));
  const total = items.reduce((sum, item) => sum + item.value, 0);

  if (loading) {
    return (
      <div data-slot="bar-list" aria-busy className={cn("flex flex-col gap-1", className)} {...props}>
        {Array.from({ length: Math.min(limit ?? visible ?? 5, 5) }, (_, i) => (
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

  const list = rows.length ? (
    <ul aria-label={label} className="flex flex-col gap-1">
      {rows.map((item, rank) => {
        const change =
          item.previous === undefined || item.previous === 0 ? null : (item.value - item.previous) / item.previous;
        const changed = change !== null && Math.abs(change) >= 0.005;
        const chosen = selected === item.name;
        const both = Boolean(onSelect && item.href);
        // With a covering button, the row's own text is hidden from screen readers; the button says it all.
        const hide = both || undefined;
        const link = both && (
          <a
            href={item.href}
            aria-label={labels.open(item.name)}
            className={cn(
              "focus-ring motion-fade relative z-[1] flex size-5 shrink-0 items-center justify-center rounded-sm text-fg-muted opacity-0 hover:text-fg [&_svg]:size-3.5",
              "group-hover/row:opacity-100 group-focus-within/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
            )}
          >
            <ArrowSquareOutIcon />
          </a>
        );
        const content = (
          <>
            {/* The bar sits behind the name only, so the numbers line up in their own columns. */}
            <span className="relative flex min-w-0 flex-1 items-center gap-2 px-2">
              {/* Full width and slid into place, so a new value glides there and the corners stay round. */}
              <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[4px]">
                <span
                  data-slot="bar-list-bar"
                  className="motion-fill absolute inset-0 rounded-[4px]"
                  style={{
                    translate: `${(max ? item.value / max : 0) * 100 - 100}% 0`,
                    // The chosen row's bar is a step darker, beside its bolder name.
                    background:
                      color ??
                      (chosen
                        ? "color-mix(in oklab, var(--qui-fg) 18%, var(--qui-surface))"
                        : "var(--qui-surface-active)"),
                  }}
                />
              </span>
              {item.icon && (
                <span aria-hidden={hide} className="relative flex shrink-0 [&_svg]:size-4">
                  {item.icon}
                </span>
              )}
              <span aria-hidden={hide} className="relative truncate">
                {item.name}
              </span>
              {link}
            </span>
            {changed && (
              <span
                aria-hidden={hide}
                className={cn(
                  "nums flex shrink-0 items-center gap-0.5 text-xs [&_svg]:size-3",
                  (change as number) > 0 ? "text-success" : "text-danger",
                )}
              >
                {(change as number) > 0 ? <ArrowUpRightIcon weight="bold" /> : <ArrowDownRightIcon weight="bold" />}
                <span className="sr-only">{(change as number) > 0 ? labels.up : labels.down}</span>
                {percent(Math.abs(change as number))}
              </span>
            )}
            <span aria-hidden={hide} className="nums w-16 shrink-0 text-right">
              {text(item.value)}
            </span>
            {share && (
              <span aria-hidden={hide} className="nums w-10 shrink-0 text-right text-fg-subtle">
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
        if (both && onSelect && item.href) {
          // A row that filters and links: the button covers the row, and the link sits above it, so neither is inside the other.
          const spoken = [
            item.name,
            changed ? `${(change as number) > 0 ? labels.up : labels.down} ${percent(Math.abs(change as number))}` : "",
            text(item.value),
            share && total ? percent(item.value / total) : "",
          ]
            .filter(Boolean)
            .join(", ");
          return (
            // Keyed by rank, so when the numbers change each place's bar glides; moving rows would cut that short.
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the rank is the row's identity here
              key={rank}
              data-selected={chosen || undefined}
              className="group/row motion-arrive relative"
              style={arriveDelay(rank)}
            >
              <button
                type="button"
                aria-pressed={chosen}
                aria-label={spoken}
                onClick={() => onSelect(item.name)}
                className="focus-ring absolute inset-0 rounded-[4px]"
              />
              {/* After the button, so the link inside the row paints above it. */}
              <div
                className={cn(row, "pointer-events-none group-hover/row:bg-surface-hover [&_a]:pointer-events-auto")}
              >
                {content}
              </div>
            </li>
          );
        }
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: keyed by rank, as above
          <li key={rank} data-selected={chosen || undefined} className="motion-arrive" style={arriveDelay(rank)}>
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
  ) : (
    <p className="grid min-h-16 place-items-center text-(length:--qui-text) text-fg-subtle">
      {labels.noMatches(query.trim())}
    </p>
  );

  const scrolls = Boolean(visible && found.length > visible);

  return (
    <div
      ref={arriveRef}
      data-slot="bar-list"
      data-arriving={arriving || undefined}
      className={cn("flex flex-col gap-2", className)}
      {...props}
    >
      {search && (
        <Input
          enterKeyHint="search"
          aria-label={`${labels.search}: ${label}`}
          placeholder={labels.search}
          value={query}
          onValueChange={(next) => setQuery(String(next))}
          leading={<MagnifyingGlassIcon />}
          clearable
        />
      )}
      {headings && (
        <div
          aria-hidden
          data-slot="bar-list-headings"
          // Lined up with the columns; a scrolling list keeps its scroll bar's lane on the right.
          className={cn("flex items-center gap-3 text-xs text-fg-muted", scrolls && "pr-2")}
        >
          <span className="min-w-0 flex-1 truncate px-2">{headings.name}</span>
          <span className="w-16 shrink-0 text-right">{headings.value}</span>
          {share && <span className="w-10 shrink-0 text-right">{headings.share ?? "%"}</span>}
        </div>
      )}
      {scrolls ? (
        <ScrollArea
          fade="glass"
          // The rows that fit, their gaps, half of the next row, and the padding below.
          style={{
            maxHeight: `calc(${(visible ?? 0) + 0.5} * var(--qui-item-h) + ${visible ?? 0} * 0.25rem + 0.5rem)`,
          }}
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
      {limit !== undefined && found.length > limit && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="focus-ring motion-control self-start rounded-sm px-2 text-[calc(var(--qui-text)-0.0625rem)] text-fg-muted hover:text-fg"
        >
          {open ? labels.less : labels.more(found.length)}
        </button>
      )}
    </div>
  );
}
