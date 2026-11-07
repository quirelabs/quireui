"use client";

import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "@phosphor-icons/react/ssr";
import {
  type ComponentProps,
  createContext,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useContext,
  useState,
} from "react";
import { cn } from "@/registry/lib/cn";
import { Badge } from "@/registry/ui/badge";
import { Card, CardLink } from "@/registry/ui/card";
import { Meter } from "@/registry/ui/progress";
import { Skeleton, SkeletonText } from "@/registry/ui/skeleton";

export type StatPoint = {
  /** Names the point, like "Oct 12". Unique within a series; cards in a group match on it. */
  label: string;
  value: number;
};

/** Options for `Intl.NumberFormat`, or your own function. */
export type StatFormat = Intl.NumberFormatOptions | ((value: number) => string);

export type StatCardLabels = {
  up: string;
  down: string;
  flat: string;
  noData: string;
  failed: string;
  retry: string;
  /** Added to the name of a point that is still being counted. */
  partial: string;
  /** Names the sparkline for screen readers. */
  chart: (label: string) => string;
  /** The line under the goal's bar. */
  goal: (percent: number, goal: string) => string;
};

const defaultLabels: StatCardLabels = {
  up: "Up",
  down: "Down",
  flat: "No change",
  noData: "No data",
  failed: "Could not load",
  retry: "Retry",
  partial: "so far",
  chart: (label) => `${label} over time`,
  goal: (percent, goal) => `${percent}% of ${goal} goal`,
};

const FLAT = 0.05; // rounds to 0.0, so it reads as no change rather than an arrow beside a zero
const PAD = 8; // room above and below the line, in the chart's 0 to 100 units, for the dot
const BAR = 0.7; // of each point's width; the rest is the gap between bars

const toText = (value: number, format: StatFormat | undefined, locale: string) =>
  typeof format === "function" ? format(value) : new Intl.NumberFormat(locale, format).format(value);

const clamp = (value: number, last: number) => Math.min(last, Math.max(0, value));

const GroupContext = createContext<{
  active: string | null;
  setActive: (label: string | null) => void;
} | null>(null);

function Sparkline({
  series,
  previous,
  bars,
  partial,
  index,
  onScrub,
  name,
  describe,
}: {
  series: StatPoint[];
  previous?: number[];
  bars: boolean;
  partial: boolean;
  /** The point being looked at, or -1. */
  index: number;
  onScrub: (index: number | null) => void;
  name: string;
  describe: (index: number) => string;
}) {
  const last = series.length - 1;
  const points = series.map((point) => point.value);
  // Bars are read by their height, so they stand on zero. A line is read by its shape.
  const values = [...points, ...(previous ?? []), ...(bars ? [0] : [])];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const bottom = bars ? 0 : PAD;
  const x = (i: number) => (bars ? ((i + 0.5) / series.length) * 100 : (i / last) * 100);
  const y = (value: number) =>
    high === low ? 50 : 100 - bottom - ((value - low) / (high - low)) * (100 - PAD - bottom);
  const path = (line: number[]) => line.map((value, i) => `${i ? "L" : "M"}${x(i)} ${y(value)}`).join("");
  const line = path(points);

  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const along = (event.clientX - box.left) / box.width;
    onScrub(clamp(bars ? Math.floor(along * series.length) : Math.round(along * last), last));
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const from = index < 0 ? last : index;
    const page = Math.max(1, Math.round(series.length / 10));
    const to = {
      ArrowLeft: from - 1,
      ArrowDown: from - 1,
      ArrowRight: from + 1,
      ArrowUp: from + 1,
      PageDown: from - page,
      PageUp: from + page,
      Home: 0,
      End: last,
    }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      onScrub(clamp(to, last));
    } else if (event.key === "Escape" && index >= 0) {
      onScrub(null);
    }
  };

  return (
    // A slider, because that is what it is: one value picked along a line, by key as well as by pointer.
    <div
      data-slot="stat-card-chart"
      role="slider"
      tabIndex={0}
      aria-label={name}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={index < 0 ? last : index}
      aria-valuetext={describe(index < 0 ? last : index)}
      onPointerDown={scrub}
      onPointerMove={scrub}
      onPointerLeave={() => onScrub(null)}
      onPointerCancel={() => onScrub(null)}
      onBlur={() => onScrub(null)}
      onKeyDown={onKeyDown}
      // Sideways scrubs, up and down still scrolls the page. Above a CardLink, so it keeps its pointer.
      className="focus-ring relative z-[1] h-12 touch-pan-y rounded-control"
    >
      <svg
        aria-hidden
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full overflow-visible text-fg-muted"
      >
        {bars ? (
          points.map((value, i) => (
            <rect
              key={series[i].label}
              x={x(i) - (BAR * 50) / series.length}
              y={Math.min(y(value), y(0))}
              width={(BAR * 100) / series.length}
              height={Math.abs(y(value) - y(0))}
              className={cn(
                "fill-current",
                i === index ? "text-fg" : partial && i === last ? "opacity-25" : "opacity-50",
              )}
            />
          ))
        ) : (
          <path d={`${line}L100 100L0 100Z`} className="fill-current opacity-[0.07]" />
        )}
        {previous && (
          <path
            data-slot="stat-card-previous"
            d={path(previous.slice(0, series.length))}
            vectorEffect="non-scaling-stroke"
            strokeDasharray="3 3"
            className="fill-none stroke-fg-subtle stroke-[1.25]"
          />
        )}
        {!bars && (
          <path
            d={partial ? path(points.slice(0, -1)) : line}
            vectorEffect="non-scaling-stroke"
            className="fill-none stroke-current stroke-[1.5]"
          />
        )}
        {!bars && partial && (
          <path
            data-slot="stat-card-partial"
            d={`M${x(last - 1)} ${y(points[last - 1])}L100 ${y(points[last])}`}
            vectorEffect="non-scaling-stroke"
            strokeDasharray="3 3"
            className="fill-none stroke-current stroke-[1.5]"
          />
        )}
      </svg>
      {index >= 0 && !bars && (
        <>
          <span
            aria-hidden
            className="absolute inset-y-0 w-px -translate-x-1/2 bg-border-strong"
            style={{ left: `${x(index)}%` }}
          />
          <span
            aria-hidden
            className="absolute size-2 -translate-1/2 rounded-full bg-fg ring-2 ring-surface"
            style={{ left: `${x(index)}%`, top: `${y(series[index].value)}%` }}
          />
        </>
      )}
    </div>
  );
}

export type StatCardProps = Omit<ComponentProps<typeof Card>, "children"> & {
  /** What is measured, like "Revenue". */
  label: string;
  /** The figure. A number goes through `format`; a string shows as it is. `null` says there is no data. */
  value?: number | string | null;
  /** How numbers read, here and in the sparkline. */
  format?: StatFormat;
  /** Passed to `Intl.NumberFormat`. Fixed rather than read from the browser, so server and client agree. Defaults to en-US. */
  locale?: string;
  /** The change against `period`, signed: 4.2 or -1.8. */
  delta?: number;
  /** `percent` shows 12.4%; `value` shows the change through `format`, for counts where a percentage misleads. Defaults to percent. */
  deltaUnit?: "percent" | "value";
  /** For latency, churn or spend: going down is the good direction, so it turns green. */
  lowerIsBetter?: boolean;
  /** What the change is against, like "vs last month". */
  period?: ReactNode;
  /** The points of the sparkline, oldest first. Hover, touch or arrow keys read any one of them. Pass `[]` while loading to hold its space. */
  series?: StatPoint[];
  /** The period before, point for point with `series`. Draws a dashed line and gives each point its own change. */
  previous?: number[];
  /** `bars` suits counts per day, and stands on zero; `line` suits a level that moves. Defaults to line. */
  chart?: "line" | "bars";
  /** The last point is still being counted, like today. It is drawn apart and named "so far", and has no change of its own. */
  partial?: boolean;
  /** A target for `value`, shown as a bar with how far along it is. */
  goal?: number;
  /** A small icon at the end of the label row. */
  icon?: ReactNode;
  /** A button or menu at the end of the label row. */
  action?: ReactNode;
  /** Makes the whole card a link: `{ href: "/revenue" }`, or `{ render: <Link href="/revenue" /> }`. */
  link?: ComponentProps<typeof CardLink>;
  /** Makes the whole card a toggle, like choosing which figure a larger chart shows. The sparkline keeps working. */
  onSelect?: () => void;
  /** The card is the chosen one, with `onSelect`. */
  selected?: boolean;
  /** Shows placeholders in the shape of the figures, so nothing moves when they arrive. */
  loading?: boolean;
  /** The figures failed to load: says so in place of the value. */
  error?: boolean;
  /** Offers Retry with `error`. */
  onRetry?: () => void;
  /** Replaces the card's words, for other languages. */
  labels?: Partial<StatCardLabels>;
};

/**
 * One figure with its change and, when there is a series, a sparkline that reads out any point.
 * Hovering, touching or arrowing along the line swaps the headline for that point.
 */
export function StatCard({
  label,
  value,
  format,
  locale = "en-US",
  delta,
  deltaUnit = "percent",
  lowerIsBetter = false,
  period,
  series,
  previous,
  chart = "line",
  partial = false,
  goal,
  icon,
  action,
  link,
  onSelect,
  selected = false,
  loading = false,
  error = false,
  onRetry,
  labels: customLabels,
  className,
  ...props
}: StatCardProps) {
  const labels = { ...defaultLabels, ...customLabels };
  const [own, setOwn] = useState<string | null>(null);
  const group = useContext(GroupContext);
  const active = group ? group.active : own;
  const setActive = group ? group.setActive : setOwn;

  const charted = series && series.length > 1 ? series : undefined;
  const index = charted && active !== null ? charted.findIndex((point) => point.label === active) : -1;
  const point = charted?.[index];
  const unfinished = (at: number) => partial && at === (charted?.length ?? 0) - 1;

  const text = (number: number) => toText(number, format, locale);
  const shown = point ? point.value : value;

  // A point's change only exists against the same point of the period before.
  const change = (at: number) => {
    const before = previous?.[at];
    const now = charted?.[at]?.value;
    if (before === undefined || now === undefined || unfinished(at)) return undefined;
    if (deltaUnit === "value") return now - before;
    return before === 0 ? undefined : ((now - before) / Math.abs(before)) * 100;
  };
  const shownDelta = point ? change(index) : delta;

  const amount = (change: number) =>
    deltaUnit === "percent" ? `${Math.abs(change).toFixed(1)}%` : text(Math.abs(change));
  const direction = (change: number) => (Math.abs(change) < FLAT ? labels.flat : change > 0 ? labels.up : labels.down);

  const flat = shownDelta !== undefined && Math.abs(shownDelta) < FLAT;
  const rising = shownDelta !== undefined && shownDelta > 0;

  const named = (at: number) => (unfinished(at) ? `${charted?.[at].label}, ${labels.partial}` : charted?.[at].label);

  const describe = (at: number) => {
    const now = charted?.[at];
    if (!now) return "";
    const difference = change(at);
    const read = `${named(at)}: ${text(now.value)}`;
    if (difference === undefined) return read;
    return Math.abs(difference) < FLAT
      ? `${read}, ${labels.flat}`
      : `${read}, ${direction(difference)} ${amount(difference)}`;
  };

  const blank = shown === null || shown === undefined;
  const figures = !loading && !error && !blank;
  const reached = typeof value === "number" && goal ? Math.round((value / goal) * 100) : 0;

  return (
    <Card
      data-slot="stat-card"
      data-selected={(onSelect && selected) || undefined}
      aria-busy={loading || undefined}
      className={cn("gap-1 p-4 data-selected:border-fg", className)}
      {...props}
    >
      <div className="flex min-h-5 items-center justify-between gap-2 text-fg-muted [&_svg]:size-4">
        {onSelect ? (
          // The whole card is the button, the way a CardLink makes it a link.
          <CardLink render={<button type="button" aria-pressed={selected} onClick={onSelect} />}>{label}</CardLink>
        ) : link ? (
          <CardLink {...link}>{label}</CardLink>
        ) : (
          <span>{label}</span>
        )}
        {(icon || action) && (
          <span className="relative z-[1] flex shrink-0 items-center gap-1">
            {icon}
            {action}
          </span>
        )}
      </div>

      <div data-slot="stat-card-value" className="nums text-2xl leading-8 font-semibold tracking-tight">
        {loading ? (
          <SkeletonText className="w-2/5 min-w-20" />
        ) : error ? (
          <span className="text-(length:--qui-text) font-normal tracking-normal text-fg-muted">{labels.failed}</span>
        ) : blank ? (
          <span className="text-(length:--qui-text) font-normal tracking-normal text-fg-muted">{labels.noData}</span>
        ) : typeof shown === "number" ? (
          text(shown)
        ) : (
          shown
        )}
      </div>

      {/* A fixed row, with the delta under the value, so scrubbing never pushes anything sideways. */}
      {(delta !== undefined || period || charted || loading || (error && onRetry)) && (
        <div className="flex min-h-5 items-center gap-1.5 text-[calc(var(--qui-text)-0.0625rem)] text-fg-muted">
          {loading && <SkeletonText className="w-3/5" />}
          {error && onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="focus-ring relative z-[1] rounded-sm text-fg underline underline-offset-2"
            >
              {labels.retry}
            </button>
          )}
          {figures && shownDelta !== undefined && (
            <Badge
              size="sm"
              tone={flat ? "neutral" : rising !== lowerIsBetter ? "success" : "danger"}
              data-slot="stat-card-delta"
            >
              {flat ? (
                <MinusIcon weight="bold" />
              ) : rising ? (
                <ArrowUpRightIcon weight="bold" />
              ) : (
                <ArrowDownRightIcon weight="bold" />
              )}
              <span className="sr-only">{direction(shownDelta)} </span>
              {!flat && amount(shownDelta)}
            </Badge>
          )}
          {figures && <span className="truncate">{point ? named(index) : period}</span>}
        </div>
      )}

      {!!goal &&
        (loading ? (
          <Skeleton className="mt-2 h-1 rounded-full" />
        ) : (
          figures &&
          typeof value === "number" && (
            <Meter
              value={value}
              max={goal}
              size="sm"
              thresholds={false}
              aria-label={labels.goal(reached, text(goal))}
              className="mt-2 flex-col-reverse gap-1.5 [&>div:first-child]:text-[calc(var(--qui-text)-0.0625rem)]"
              valueLabel={labels.goal(reached, text(goal))}
            />
          )
        ))}

      {series &&
        (charted && !loading && !error ? (
          <div className="mt-2">
            <Sparkline
              series={charted}
              previous={previous}
              bars={chart === "bars"}
              partial={partial}
              index={index}
              onScrub={(at) => setActive(at === null ? null : charted[at].label)}
              name={labels.chart(label)}
              describe={describe}
            />
          </div>
        ) : (
          // Same height as the line, so a card keeps its size between loading and loaded.
          <Skeleton className={cn("mt-2 h-12", !loading && "invisible")} />
        ))}
    </Card>
  );
}

export type StatCardGroupProps = ComponentProps<"div"> & {
  /** The point the cards show, by its `label`, when you control it, so a chart and the cards follow one cursor. */
  active?: string | null;
  /** Called as the point changes, with its `label`, or null when it is let go. */
  onActiveChange?: (active: string | null) => void;
};

/**
 * A row of stat cards that wraps to fit. Their sparklines move together: looking at Oct 12 on one
 * shows Oct 12 on all of them, matched by each point's `label`.
 */
export function StatCardGroup({ active: controlled, onActiveChange, className, ...props }: StatCardGroupProps) {
  const [own, setOwn] = useState<string | null>(null);
  const active = controlled !== undefined ? controlled : own;
  const setActive = (next: string | null) => {
    setOwn(next);
    onActiveChange?.(next);
  };
  return (
    <GroupContext.Provider value={{ active, setActive }}>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls, and this is a row of figures */}
      <div
        data-slot="stat-card-group"
        role="group"
        className={cn("grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3", className)}
        {...props}
      />
    </GroupContext.Provider>
  );
}
