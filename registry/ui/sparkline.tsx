"use client";

import { type ComponentProps, type CSSProperties, type KeyboardEvent, type PointerEvent, useId, useState } from "react";
import { useArrive } from "@/registry/lib/arrive";
import { cn } from "@/registry/lib/cn";
import { type Curve, forward, type Point, pathOf, pt, segmentsOf } from "@/registry/lib/curve";
import { useTween } from "@/registry/lib/tween";

export type SparklinePoint = {
  /** Names the point, like "Oct 12". Unique within the line; synced sparklines match on it. */
  label: string;
  value: number;
};

/** Options for `Intl.NumberFormat`, or your own function. */
export type SparklineFormat = Intl.NumberFormatOptions | ((value: number) => string);

export type SparklineProps = Omit<ComponentProps<"div">, "children" | "color"> & {
  /** Names it for screen readers, like "Revenue over time". */
  label: string;
  /** The points, oldest first: numbers, or `{ label, value }` to name each one. */
  data: (number | SparklinePoint)[];
  /** `line` for a level that moves; `bars` for counts per day, standing on zero. Defaults to line. */
  type?: "line" | "bars";
  /** How the line runs between points. Defaults to linear. */
  curve?: Curve;
  /** A soft fill under the line. Defaults to true. */
  fill?: boolean;
  /** `neutral`, the default, keeps it quiet beside a figure. `trend` turns it green or red by where it ended against where it started. Or any CSS colour. */
  color?: "neutral" | "trend" | (string & {});
  /** For latency, churn or spend: going down is the good direction for `trend`. */
  lowerIsBetter?: boolean;
  /** The period before, point for point, drawn dashed behind it. */
  previous?: number[];
  /** The last point is still being counted, like today: drawn apart, and left out of `trend`. */
  partial?: boolean;
  /** How values read to screen readers. */
  format?: SparklineFormat;
  /** Passed to `Intl.NumberFormat`. Defaults to en-US. */
  locale?: string;
  /** Lets pointer, touch and arrow keys read any point. Turn it off in dense tables, so rows do not each add a tab stop. Defaults to true. */
  interactive?: boolean;
  /** The point being read, by its label, when you control it, so several sparklines follow one cursor. */
  active?: string | null;
  /** Called as the point being read changes, with its label, or null when it is let go. */
  onActiveChange?: (active: string | null) => void;
  /** What screen readers hear at a point. Defaults to its label and value. */
  valueText?: (index: number) => string;
  /** Lets it arrive when it first scrolls into view and glide to new numbers. Defaults to true. */
  animate?: boolean;
};

const PAD = 8; // room above and below the line, in the chart's 0 to 100 units, for the dot
const BAR = 0.7; // of each point's width; the rest is the gap between bars
const MIN_SPAN = 0.2; // the least range a line's scale covers, as a share of its largest value

const clamp = (value: number, last: number) => Math.min(last, Math.max(0, value));

/**
 * A small trend with no axes, beside a figure, in a table row or a card. Point at it, touch it or
 * arrow along it to read any point; several can follow one cursor.
 */
export function Sparkline({
  label,
  data,
  type = "line",
  curve = "linear",
  fill = true,
  color = "neutral",
  lowerIsBetter = false,
  previous,
  partial = false,
  format,
  locale = "en-US",
  interactive = true,
  active: controlled,
  onActiveChange,
  valueText,
  animate = true,
  className,
  style,
  ...props
}: SparklineProps) {
  const id = useId().replace(/[^\w-]/g, "");
  const [own, setOwn] = useState<string | null>(null);
  const series = data.map((item, i) => (typeof item === "number" ? { label: String(i + 1), value: item } : item));
  const active = controlled !== undefined ? controlled : own;
  const setActive = (next: string | null) => {
    setOwn(next);
    onActiveChange?.(next);
  };

  const count = series.length;
  const last = count - 1;
  const bars = type === "bars";
  const points = series.map((point) => point.value);
  // The shape draws from numbers that glide to new values; the scale reads the values themselves.
  const glided = useTween([...points, ...(previous ?? []).slice(0, count)], animate);
  const drawn = glided.slice(0, count);
  const drawnBefore = glided.slice(count);
  const { ref: arriveRef, arriving } = useArrive<HTMLDivElement>(animate);
  const index = interactive && active !== null ? series.findIndex((point) => point.label === active) : -1;

  // Bars are read by their height, so they stand on zero. A line is read by its shape.
  const values = [...points, ...(previous ?? []).slice(0, count), ...(bars ? [0] : [])];
  // Reduced, not spread: a very long series spread into Math.min overflows the call stack.
  let low = values.reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY);
  let high = values.reduce((a, b) => Math.max(a, b), Number.NEGATIVE_INFINITY);
  // A line zooms in on its range, but never past a fifth of its size, so 10 to 11 does not read as a spike.
  const least = Math.max(Math.abs(low), Math.abs(high)) * MIN_SPAN;
  if (!bars && high - low < least) {
    const middle = (high + low) / 2;
    low = middle - least / 2;
    high = middle + least / 2;
  }
  const bottom = bars ? 0 : PAD;
  const x = (i: number) => (bars ? ((i + 0.5) / count) * 100 : count === 1 ? 50 : (i / last) * 100);
  const y = (value: number) =>
    high === low ? 50 : 100 - bottom - ((value - low) / (high - low)) * (100 - PAD - bottom);
  const at = (line: number[]): Point[] => line.map((value, i) => [x(i), y(value)]);

  // Trend compares the last whole point with the first, so a day still being counted cannot turn it red.
  const settled = partial && count > 2 ? points[last - 1] : points[last];
  const good = settled === points[0] ? null : settled > points[0] !== lowerIsBetter;
  const tone =
    color === "neutral"
      ? undefined
      : color === "trend"
        ? good === null
          ? undefined
          : good
            ? "var(--qui-success)"
            : "var(--qui-danger)"
        : color;

  const text = (value: number) =>
    typeof format === "function" ? format(value) : new Intl.NumberFormat(locale, format).format(value);
  // Points given as plain numbers have no names worth reading, so they read as their value alone.
  const named = data.some((item) => typeof item !== "number");
  const describe = (i: number) => {
    if (valueText) return valueText(i);
    const point = series[i];
    if (!point) return "";
    return named ? `${point.label}: ${text(point.value)}` : text(point.value);
  };

  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const along = (event.clientX - box.left) / box.width;
    setActive(series[clamp(bars ? Math.floor(along * count) : Math.round(along * last), last)].label);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const from = index < 0 ? last : index;
    const page = Math.max(1, Math.round(count / 10));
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
      setActive(series[clamp(to, last)].label);
    } else if (event.key === "Escape" && index >= 0) {
      setActive(null);
    }
  };

  // The last step of the line, dashed while the last point is still being counted.
  const line = at(drawn);
  const segments = segmentsOf(line, curve);
  const tail = partial && count > 1 ? segments.slice(curve === "step" ? -2 : -1) : [];
  const solid = line.length ? `M${pt(line[0])}${forward(segments.slice(0, segments.length - tail.length))}` : "";

  const interaction = interactive
    ? {
        role: "slider",
        tabIndex: 0,
        "aria-label": label,
        "aria-orientation": "horizontal" as const,
        "aria-valuemin": 0,
        "aria-valuemax": Math.max(0, last),
        "aria-valuenow": index < 0 ? Math.max(0, last) : index,
        "aria-valuetext": count ? describe(index < 0 ? last : index) : undefined,
        onPointerDown: scrub,
        onPointerMove: scrub,
        onPointerLeave: () => setActive(null),
        onPointerCancel: () => setActive(null),
        onBlur: () => setActive(null),
        onKeyDown,
      }
    : { role: "img", "aria-label": count ? `${label}. ${describe(last)}` : label };

  return (
    // A slider, because that is what it is: one value picked along a line, by key as well as by pointer.
    <div
      ref={arriveRef}
      data-slot="sparkline"
      data-arriving={arriving || undefined}
      {...interaction}
      // Sideways scrubs, up and down still scrolls the page. Above a card's link, so it keeps its pointer.
      className={cn(
        "relative z-[1] h-12 rounded-control",
        tone ? "text-(--sparkline-color)" : "text-fg-muted",
        interactive && "focus-ring touch-pan-y",
        className,
      )}
      style={{ ...(tone ? { "--sparkline-color": tone } : null), ...style } as CSSProperties}
      {...props}
    >
      {count > 0 && (
        <svg
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          // Arrives rising a few pixels into place.
          className="motion-arrive absolute inset-0 size-full overflow-visible"
          style={{ "--arrive-from": "0 3px" } as CSSProperties}
        >
          {bars ? (
            drawn.map((value, i) => (
              <rect
                key={series[i].label}
                data-slot="sparkline-bar"
                x={x(i) - (BAR * 50) / count}
                y={Math.min(y(value), y(0))}
                width={(BAR * 100) / count}
                height={Math.abs(y(value) - y(0))}
                className={cn(
                  "fill-current",
                  i === index ? (tone ? "" : "text-fg") : partial && i === last ? "opacity-25" : "opacity-50",
                )}
              />
            ))
          ) : (
            <>
              {fill && count > 1 && (
                <>
                  <defs>
                    <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0" stopColor="currentColor" stopOpacity={tone ? 0.18 : 0.12} />
                      <stop offset="1" stopColor="currentColor" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <path
                    data-slot="sparkline-fill"
                    d={`${pathOf(line, curve)}L100 100L0 100Z`}
                    fill={`url(#${id}-fill)`}
                  />
                </>
              )}
              {previous && (
                <path
                  data-slot="sparkline-previous"
                  d={pathOf(at(drawnBefore), curve)}
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray="3 3"
                  className="fill-none stroke-fg-subtle stroke-[1.25]"
                />
              )}
              <path
                data-slot="sparkline-line"
                d={solid}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
                strokeLinecap="round"
                className="fill-none stroke-current stroke-2"
              />
              {tail.length > 0 && (
                <path
                  data-slot="sparkline-partial"
                  d={`M${pt(tail[0].from)}${forward(tail)}`}
                  vectorEffect="non-scaling-stroke"
                  strokeDasharray="3 3"
                  className="fill-none stroke-current stroke-2"
                />
              )}
            </>
          )}
        </svg>
      )}
      {/* The latest point, marked while nothing is being read. */}
      {index < 0 && !bars && count > 1 && (
        <span
          aria-hidden
          data-slot="sparkline-end"
          className={cn(
            "motion-arrive absolute size-1.5 -translate-1/2 rounded-full ring-2 ring-surface",
            tone ? "bg-current" : "bg-fg-muted",
          )}
          style={{ left: `${x(last)}%`, top: `${y(drawn[last])}%`, "--arrive-delay": "120ms" } as CSSProperties}
        />
      )}
      {index >= 0 && !bars && (
        <>
          <span
            aria-hidden
            className="absolute inset-y-0 w-px -translate-x-1/2 bg-border-strong"
            style={{ left: `${x(index)}%` }}
          />
          <span
            aria-hidden
            className={cn(
              "motion-appear absolute size-2 -translate-1/2 rounded-full ring-2 ring-surface",
              tone ? "bg-current" : "bg-fg",
            )}
            style={{ left: `${x(index)}%`, top: `${y(drawn[index])}%`, "--appear-scale": 0.5 } as CSSProperties}
          />
        </>
      )}
    </div>
  );
}
