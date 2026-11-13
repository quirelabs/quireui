"use client";

import {
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useArrive } from "@/registry/lib/arrive";
import { cn } from "@/registry/lib/cn";
import { backward, type Curve, forward, type Point, pt, segmentsOf } from "@/registry/lib/curve";
import { useTween } from "@/registry/lib/tween";
import { Skeleton } from "@/registry/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/registry/ui/table";

export type ChartSeries = {
  /** The field in each row that holds this series' value. */
  key: string;
  /** Its name in the legend, the tooltip and the table. */
  label: string;
  /** A CSS colour. Defaults to the chart slot for its place in `series`, which it keeps when others are hidden. */
  color?: string;
  /** A field holding the period before, drawn dashed behind it and shown in the tooltip. */
  previous?: string;
  /** Draws this series its own way, like a line over bars for an average. Defaults to the chart's `type`. */
  type?: ChartType;
};

export type ChartType = "line" | "area" | "bar";
export type { Curve as ChartCurve };

/** What the tooltip reads at a row, for drawing your own. */
export type ChartPoint = {
  /** The row's `x`. */
  x: string;
  index: number;
  row: Row;
  /** Every series showing, with its value, its period-before value and colour. */
  values: { series: ChartSeries; value: number | null; previous: number | null; color: string }[];
  /** The stacked series' sum, when the chart stacks. */
  total: number | null;
  notes: ChartNote[];
  /** The row is still being counted. */
  partial: boolean;
};

/** Options for `Intl.NumberFormat`, or your own function. */
export type ChartFormat = Intl.NumberFormatOptions | ((value: number) => string);

/** A goal or a limit across the plot. With `to`, a band between two values, like an acceptable range. */
export type ChartReference = { value: number; to?: number; label: string };

/** An event on the timeline, by a row's `x`, like a deploy or a launch. With `to`, a span of rows. */
export type ChartNote = { x: string; to?: string; label: string };

export type ChartLabels = {
  noData: string;
  /** The button that downloads the numbers. */
  download: string;
  /** The button that shows the numbers as a table. */
  table: string;
  /** Added to the last point's name with `partial`. */
  partial: string;
  /** Shown before the period-before value in the tooltip. */
  previous: string;
  /** The unit after a range's length, like "8 days". */
  rows: string;
  /** The stacked series' sum in the tooltip. */
  total: string;
};

const defaultLabels: ChartLabels = {
  noData: "No data",
  download: "Download CSV",
  table: "Table",
  partial: "so far",
  previous: "Before",
  rows: "days",
  total: "Total",
};

const TICKS = 4; // gridlines a reader can count at a glance
const LABEL_WIDTH = 72; // room each label on the bottom axis needs, so neighbours never touch
const FALLBACK_WIDTH = 640; // until the plot is measured, as on the server
const DRAG = 4; // pixels a press has to move before it selects a range rather than picking a row
const NOTE_ROOM = 120; // pixels a note's name needs beside its marker; closer notes keep theirs for the tooltip

// A spreadsheet runs a cell that starts with these, so text that does is kept as text.
const cell = (value: unknown) => {
  let text = String(value ?? "");
  // Spaces and line breaks in front do not stop a spreadsheet reading a formula, so look past them.
  const lead = text.replace(/^[\s\u00a0]+/, "");
  if (/^[=+@]/.test(lead) || /^[\t\r\n]/.test(text) || (/^-/.test(lead) && Number.isNaN(Number(lead))))
    text = `'${text}`;
  // Quoted whenever it holds a separator or any line break, so a value can never start a new row.
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

type Row = Record<string, unknown>;

const numberAt = (row: Row | undefined, key: string | undefined) => {
  if (!row || !key) return null;
  const value = row[key];
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

// Round steps of 1, 2, 2.5 or 5, so the axis reads 0, 2,000, 4,000 rather than 0, 1,837, 3,674.
function niceStep(range: number) {
  const raw = range / TICKS;
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 2.5 ? 2.5 : unit <= 5 ? 5 : 10) * power;
}

function axis(values: number[], zero: boolean, fixed: { min?: number; max?: number }) {
  // Counted in a loop: spreading a long series into Math.min overflows the call stack.
  let lowest = Number.POSITIVE_INFINITY;
  let highest = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (value < lowest) lowest = value;
    if (value > highest) highest = value;
  }
  let min = fixed.min ?? (values.length ? lowest : 0);
  let max = fixed.max ?? (values.length ? highest : 1);
  if (zero) {
    if (fixed.min === undefined) min = Math.min(0, min);
    if (fixed.max === undefined) max = Math.max(0, max);
  }
  if (min >= max) {
    if (fixed.max === undefined || fixed.min !== undefined) max = min + (Math.abs(min) || 1);
    else min = max - (Math.abs(max) || 1);
  }
  const step = niceStep(max - min);
  // A bound you set is kept exactly; one left open rounds out to the next step.
  const low = fixed.min ?? Math.floor(min / step) * step;
  const high = fixed.max ?? Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let tick = Math.ceil(low / step - 1e-9) * step; tick <= high + step * 1e-9; tick += step)
    ticks.push(Number(tick.toPrecision(12)));
  return { low, high, ticks };
}

export type ChartProps = Omit<ComponentProps<"figure">, "children"> & {
  /** Names the chart for screen readers and the table, like "Visitors by day". */
  label: string;
  /** The rows, oldest first. */
  data: Row[];
  /** The field that names each row, like "Oct 12". Unique per row; synced charts match on it. */
  x: string;
  /** The heading of that column in the table and the CSV, like "Day". Defaults to `x`. */
  xLabel?: string;
  /** What to draw from each row. */
  series: ChartSeries[];
  /** `line` for a level that moves, `area` for a total and its shape, `bar` for counts. Defaults to line. A series can set its own. */
  type?: ChartType;
  /** How lines and areas run between points. Defaults to linear. */
  curve?: Curve;
  /** Stacks bars, and areas, into one total. `percent` stacks them as shares of it, each row adding up to 100%. Lines never stack. */
  stacked?: boolean | "percent";
  /** How numbers read on the axis, the tooltip and the table. */
  format?: ChartFormat;
  /** Passed to `Intl.NumberFormat`. Fixed, so server and client agree. Defaults to en-US. */
  locale?: string;
  /** Starts the scale at zero. Defaults to true for bars and areas, which are read by their size, and false for lines. */
  zero?: boolean;
  /** The bottom of the scale, kept exactly, like 99 for uptime. Values below it are drawn at the edge. */
  min?: number;
  /** The top of the scale, kept exactly, like 100 for a percentage. */
  max?: number;
  /** How areas are filled: fading toward the baseline, or one flat tint. Defaults to gradient. */
  fill?: "gradient" | "solid";
  /** The plot's height in pixels. Defaults to 240. */
  height?: number;
  /** The row under the cursor, by its `x`, when you control it, so several charts and cards follow one cursor. */
  active?: string | null;
  /** Called as the cursor moves, with the row's `x`, or null when it leaves. */
  onActiveChange?: (active: string | null) => void;
  /** Called with a row's `x` when it is clicked or chosen with Enter, for pinning a day or opening it. */
  onPick?: (x: string) => void;
  /** Lets a drag across the plot, or Shift with the arrow keys and Enter, choose a range of rows, like the page's dates. Called with the first and last `x`. */
  onRangeSelect?: (from: string, to: string) => void;
  /** Goals and limits across the plot. */
  references?: ChartReference[];
  /** Events on the timeline, shown on the plot and named in the tooltip. Pass the same notes to every chart on a page. */
  notes?: ChartNote[];
  /** Offers the numbers as a table, with a CSV download. Defaults to true with more than one series. */
  table?: boolean;
  /** The series names above the plot, which hide and show them. Defaults to true with more than one series. */
  legend?: boolean;
  /** Which axes have labels. Defaults to both. */
  axes?: "both" | "x" | "y" | "none";
  /** The lines across the plot at each value on the scale. Defaults to true. */
  grid?: boolean;
  /** Lets the chart arrive when it first scrolls into view and its shapes glide to new data. Defaults to true. */
  animate?: boolean;
  /** False for none, or your own content inside the tooltip's frame, given what it reads at the row. */
  tooltip?: boolean | ((point: ChartPoint) => ReactNode);
  /** The last row is still being counted, like today. It is drawn apart and named "so far". */
  partial?: boolean;
  /** With rows, dims them while new ones load; without, holds the space. */
  loading?: boolean;
  /** Replaces the chart's words, for other languages. */
  labels?: Partial<ChartLabels>;
};

/**
 * Lines, areas or bars, drawn without a chart library. Point at it, or arrow along it, and one
 * tooltip reads every series at that row. The numbers are also a table, for screen readers and on request.
 */
export function Chart({
  label,
  data,
  x,
  xLabel = x,
  series,
  type = "line",
  curve = "linear",
  stacked = false,
  format,
  locale = "en-US",
  zero: zeroProp,
  min,
  max,
  fill = "gradient",
  height = 240,
  active: controlled,
  onActiveChange,
  onPick,
  onRangeSelect,
  references = [],
  notes = [],
  table,
  legend: legendProp,
  axes = "both",
  grid = true,
  tooltip = true,
  animate = true,
  partial = false,
  loading = false,
  labels: customLabels,
  className,
  ...props
}: ChartProps) {
  const labels = { ...defaultLabels, ...customLabels };
  const id = useId();
  const plotRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [own, setOwn] = useState<string | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  // A series picked out from the legend; the others step back.
  const [emphasis, setEmphasis] = useState<string | null>(null);
  const { ref: arriveRef, arriving } = useArrive<HTMLElement>(animate);
  const [local, setLocal] = useState(false);
  const [view, setView] = useState<"chart" | "table">("chart");
  // A range being chosen: by drag, or Shift and the arrow keys from an anchor.
  const [range, setRange] = useState<[number, number] | null>(null);
  const drag = useRef<{ x: number; at: number; moved: boolean } | null>(null);

  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(plot);
    return () => observer.disconnect();
  }, []);

  const active = controlled !== undefined ? controlled : own;
  const setActive = (next: string | null, mine = true) => {
    setLocal(mine && next !== null);
    setOwn(next);
    onActiveChange?.(next);
  };

  const text = (value: number) =>
    typeof format === "function" ? format(value) : new Intl.NumberFormat(locale, format).format(value);

  // Colour follows the series, by its place in `series`, so hiding one never repaints the rest.
  const colorOf = (item: ChartSeries) => item.color ?? `var(--qui-chart-${(series.indexOf(item) % 8) + 1})`;
  const shown = series.filter((item) => !hidden.includes(item.key));
  const count = data.length;
  const last = count - 1;
  const kindOf = (item: ChartSeries) => item.type ?? type;
  // Rows sit in slots when any series is bars, hidden or not, so hiding one never moves the rest.
  const bars = series.some((item) => kindOf(item) === "bar");
  const zero = zeroProp ?? series.some((item) => kindOf(item) !== "line");
  const percent = stacked === "percent";
  const lineSeries = shown.filter((item) => kindOf(item) !== "bar");

  // Bars stack with bars and areas with areas. Positive parts build up and negative ones down, so a
  // profit-and-loss stack reads right; with percent, each part is its share of the row's whole.
  // The shapes draw from a copy of the data that glides to new numbers; the scale reads the data
  // itself, so its lines and labels stay put while the shapes move.
  const keys = [...new Set(series.flatMap((item) => (item.previous ? [item.key, item.previous] : [item.key])))];
  // A hidden bar or area glides to nothing, so a stack closes up rather than jumping.
  const sinking = new Set(
    series.filter((item) => hidden.includes(item.key) && kindOf(item) !== "line").map((item) => item.key),
  );
  const glided = useTween(
    data.flatMap((row) => keys.map((key) => (sinking.has(key) ? 0 : (numberAt(row, key) ?? Number.NaN)))),
    animate,
  );
  // How present each series is, from 1 shown to 0 hidden, gliding: bars narrow and lines fade by it.
  const presence = useTween(
    series.map((item) => (hidden.includes(item.key) ? 0 : 1)),
    animate,
  );
  const presenceOf = (item: ChartSeries) => presence[series.indexOf(item)] ?? 1;
  // Series still on the plot: those shown, and those on their way out.
  const drawnBars = series.filter((item) => kindOf(item) === "bar" && presenceOf(item) > 0.01);
  const drawnLines = series.filter((item) => kindOf(item) !== "bar" && presenceOf(item) > 0.01);
  const drawn = data.map((row, r) => {
    const copy: Row = { ...row };
    keys.forEach((key, k) => {
      const value = glided[r * keys.length + k];
      if (Number.isFinite(value)) copy[key] = value;
    });
    return copy;
  });

  const stackOf = (rows: Row[], pool: ChartSeries[]) => {
    const spans = new Map<string, (readonly [number, number])[]>();
    if (stacked) {
      for (const kind of ["bar", "area"] as const) {
        const group = pool.filter((item) => kindOf(item) === kind);
        if (!group.length) continue;
        for (const item of group) spans.set(item.key, []);
        for (const row of rows) {
          const whole = percent ? group.reduce((sum, item) => sum + Math.abs(numberAt(row, item.key) ?? 0), 0) : 1;
          let up = 0;
          let down = 0;
          for (const item of group) {
            const raw = numberAt(row, item.key) ?? 0;
            const value = percent ? (whole ? (raw / whole) * 100 : 0) : raw;
            const from = value < 0 ? down : up;
            if (value < 0) down += value;
            else up += value;
            spans.get(item.key)?.push([from, from + value] as const);
          }
        }
      }
    }
    return spans;
  };
  const spans = stackOf(drawn, [...drawnBars, ...drawnLines]);
  const stackedHere = (item: ChartSeries) => spans.has(item.key);
  // Where a series reaches at a row: the top of its part in a stack, or its value.
  const topOf = (item: ChartSeries, i: number) => spans.get(item.key)?.[i]?.[1] ?? numberAt(drawn[i], item.key);

  const values = [...references.flatMap((item) => (item.to === undefined ? [item.value] : [item.value, item.to]))];
  const targetSpans = stackOf(data, shown);
  for (const item of shown) {
    const parts = targetSpans.get(item.key);
    if (parts) for (const [from, to] of parts) values.push(from, to);
    else
      for (const row of data)
        for (const value of [numberAt(row, item.key), numberAt(row, item.previous)])
          if (value !== null) values.push(value);
  }
  const negative = values.some((value) => value < 0);
  const { low, high, ticks } = axis(values, zero, {
    min: min ?? (percent && spans.size ? (negative ? -100 : 0) : undefined),
    max: max ?? (percent && spans.size ? 100 : undefined),
  });
  // The scale glides too, so hiding a series or new data never makes the rest jump; the gridlines slide with it.
  const [floor, ceiling] = useTween([low, high], animate);
  // Values past a bound you set are drawn at the edge rather than outside the plot.
  const y = (value: number) => Math.min(100, Math.max(0, 100 - ((value - floor) / (ceiling - floor || 1)) * 100));
  const xAt = (i: number) => (bars ? ((i + 0.5) / count) * 100 : count === 1 ? 50 : (i / last) * 100);
  const base = y(Math.max(low, Math.min(0, high)));
  const shareOf = (item: ChartSeries, i: number) => {
    const part = spans.get(item.key)?.[i];
    return part ? Math.abs(part[1] - part[0]) : null;
  };
  const total = (i: number) =>
    shown.filter(stackedHere).length > 1
      ? shown.filter(stackedHere).reduce((sum, item) => sum + (numberAt(data[i], item.key) ?? 0), 0)
      : null;

  const compact = Math.max(Math.abs(low), Math.abs(high)) >= 10_000;
  const asPercent = (value: number) =>
    new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(value / 100);
  const tick = (value: number) =>
    percent && spans.size
      ? asPercent(value)
      : typeof format === "function"
        ? format(value)
        : new Intl.NumberFormat(
            locale,
            compact
              ? {
                  ...format,
                  notation: "compact",
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 1,
                }
              : format,
          ).format(value);
  const widest = ticks.map(tick).reduce((a, b) => (b.length > a.length ? b : a), "");

  // As many dates as fit, always the first and the last.
  const fit = Math.max(2, Math.floor((width || FALLBACK_WIDTH) / LABEL_WIDTH));
  const every = Math.max(1, Math.ceil(count / fit));
  const dates: number[] = [];
  for (let i = 0; i < count; i += every) dates.push(i);
  if (count > 1 && dates[dates.length - 1] !== last) {
    // The last date always shows, so the one before gives way if it would sit closer than the rest.
    if (last - dates[dates.length - 1] < every) dates.pop();
    dates.push(last);
  }

  const index = active === null ? -1 : data.findIndex((row) => String(row[x]) === active);
  const position = (name: string) => data.findIndex((row) => String(row[x]) === name);
  // Notes placed on rows; ones naming a row the data does not have are left out.
  const placed = notes
    .map((note) => {
      const from = position(note.x);
      const to = note.to === undefined ? from : position(note.to);
      return { ...note, note, from: Math.min(from, to), to: Math.max(from, to) };
    })
    .filter((note) => note.from >= 0);
  const notesAt = (i: number) => placed.filter((note) => i >= note.from && i <= note.to);
  // Where a row's band starts and ends, for spans and ranges: the slot for bars, halfway to neighbours for lines.
  const edge = (i: number, side: -1 | 1) =>
    bars
      ? ((i + (side > 0 ? 1 : 0)) / count) * 100
      : Math.min(100, Math.max(0, xAt(i) + (side * 50) / Math.max(1, last)));
  const nameOf = (i: number) => `${String(data[i]?.[x] ?? "")}${partial && i === last ? `, ${labels.partial}` : ""}`;
  const describe = (i: number) =>
    `${nameOf(i)}: ${shown
      .map((item) => {
        const value = numberAt(data[i], item.key);
        return `${item.label} ${value === null ? "none" : text(value)}`;
      })
      .join(", ")}${notesAt(i)
      .map((note) => `. ${note.label}`)
      .join("")}`;

  const pointOf = (i: number): ChartPoint => ({
    x: String(data[i][x]),
    index: i,
    row: data[i],
    values: shown.map((item) => ({
      series: item,
      value: numberAt(data[i], item.key),
      previous: numberAt(data[i], item.previous),
      color: colorOf(item),
    })),
    total: total(i),
    notes: notesAt(i).map((item) => item.note),
    partial: partial && i === last,
  });

  const pointAt = (event: { clientX: number; currentTarget: HTMLElement }) => {
    const box = event.currentTarget.getBoundingClientRect();
    const along = (event.clientX - box.left) / box.width;
    const i = bars ? Math.floor(along * count) : Math.round(along * last);
    return Math.min(last, Math.max(0, i));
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
      const next = Math.min(last, Math.max(0, to));
      // Shift grows a range from where the cursor was, for choosing dates without a pointer.
      if (event.shiftKey && onRangeSelect) setRange([range ? range[0] : from, next]);
      else setRange(null);
      setActive(String(data[next][x]));
    } else if (event.key === "Enter" && range) {
      choose(range);
    } else if (event.key === "Enter" && index >= 0) {
      onPick?.(String(data[index][x]));
    } else if (event.key === "Escape" && (index >= 0 || range)) {
      setRange(null);
      setActive(null);
    }
  };

  const choose = ([a, b]: [number, number]) => {
    setRange(null);
    onRangeSelect?.(String(data[Math.min(a, b)][x]), String(data[Math.max(a, b)][x]));
  };

  const download = () => {
    const rows = [
      [xLabel, ...series.map((item) => item.label)],
      ...data.map((row) => [row[x], ...series.map((item) => numberAt(row, item.key) ?? "")]),
    ];
    const url = URL.createObjectURL(
      new Blob([rows.map((row) => row.map(cell).join(",")).join("\n")], {
        type: "text/csv",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `${label}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Unbroken stretches of points, since a missing value leaves a gap rather than a made-up zero.
  const runsOf = (points: (number | null)[]) => {
    const runs: { start: number; points: Point[] }[] = [];
    points.forEach((value, i) => {
      if (value === null) return;
      const run = runs[runs.length - 1];
      const point: Point = [xAt(i), y(value)];
      if (run && run.start + run.points.length === i) run.points.push(point);
      else runs.push({ start: i, points: [point] });
    });
    return runs;
  };
  const linePath = (points: (number | null)[]) =>
    runsOf(points)
      .map((run) => `M${pt(run.points[0])}${forward(segmentsOf(run.points, curve))}`)
      .join("");

  const legend = legendProp ?? series.length > 1;
  const yAxis = axes === "both" || axes === "y";
  const xAxis = axes === "both" || axes === "x";
  const gradientId = (k: number) => `${id.replace(/[^\w-]/g, "")}-fill-${k}`;
  const tableOn = table ?? legend;
  const empty = !count && !loading;

  return (
    <figure
      ref={arriveRef}
      data-slot="chart"
      data-arriving={arriving || undefined}
      aria-busy={loading || undefined}
      className={cn("flex flex-col gap-3", className)}
      {...props}
    >
      {(legend || tableOn) && (
        <div
          data-slot="chart-legend"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-small"
        >
          {legend &&
            series.map((item) => {
              const off = hidden.includes(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={!off}
                  // The last one showing stays, so the plot is never empty.
                  disabled={!off && shown.length === 1}
                  onClick={() =>
                    setHidden((before) => (off ? before.filter((key) => key !== item.key) : [...before, item.key]))
                  }
                  onPointerEnter={() => !off && setEmphasis(item.key)}
                  onPointerLeave={() => setEmphasis(null)}
                  onFocus={() => !off && setEmphasis(item.key)}
                  onBlur={() => setEmphasis(null)}
                  className={cn(
                    "focus-ring motion-control flex items-center gap-1.5 rounded-mark text-fg-muted hover:text-fg",
                    off && "text-fg-subtle line-through",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "shrink-0",
                      kindOf(item) === "line" ? "h-0.5 w-3 rounded-full" : "size-2.5 rounded-hair",
                    )}
                    style={{
                      background: off ? "var(--qui-border-strong)" : colorOf(item),
                    }}
                  />
                  {item.label}
                </button>
              );
            })}
          {tableOn && (
            <span className="ml-auto flex items-center gap-4">
              {view === "table" && (
                <button
                  type="button"
                  onClick={download}
                  className="focus-ring motion-control rounded-mark text-fg-muted hover:text-fg"
                >
                  {labels.download}
                </button>
              )}
              <button
                type="button"
                aria-pressed={view === "table"}
                onClick={() => setView(view === "table" ? "chart" : "table")}
                className="focus-ring motion-control rounded-mark text-fg-muted hover:text-fg aria-pressed:text-fg aria-pressed:underline"
              >
                {labels.table}
              </button>
            </span>
          )}
        </div>
      )}

      {view === "table" && tableOn ? (
        <Table aria-label={label}>
          <TableHeader>
            <TableRow>
              <TableHead>{xLabel}</TableHead>
              {series.map((item) => (
                <TableHead key={item.key} className="text-right">
                  {item.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((row, i) => (
              <TableRow key={nameOf(i)}>
                <TableCell>{nameOf(i)}</TableCell>
                {series.map((item) => {
                  const value = numberAt(row, item.key);
                  return (
                    <TableCell key={item.key} className="nums text-right">
                      {value === null ? "" : text(value)}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <div className={cn("grid gap-x-3 gap-y-2", yAxis ? "grid-cols-[auto_1fr]" : "grid-cols-1")}>
          {/* Note names get their own strip, so they never sit on a gridline or under the tooltip. */}
          {placed.length > 0 && !empty && (
            <>
              {yAxis && <span />}
              <div aria-hidden className="relative -mb-1 h-4 text-caption text-fg-muted">
                {placed.map((note, n) => {
                  const point = note.from === note.to && !bars;
                  const left = point ? xAt(note.from) : edge(note.from, -1);
                  const next = placed[n + 1];
                  const nextLeft = next ? (next.from === next.to && !bars ? xAt(next.from) : edge(next.from, -1)) : 100;
                  const room = (nextLeft - left) * ((width || FALLBACK_WIDTH) / 100);
                  // A name that would run into the next note waits for the tooltip.
                  if (room < NOTE_ROOM && next) return null;
                  return (
                    <span
                      key={`${note.x}-${note.label}`}
                      className="absolute truncate whitespace-nowrap"
                      style={{
                        left: `${left}%`,
                        maxWidth: Math.max(40, room - 8),
                        translate: point ? "-6px 0" : undefined,
                      }}
                    >
                      {note.label}
                    </span>
                  );
                })}
              </div>
            </>
          )}
          {yAxis && (
            <div
              aria-hidden
              data-slot="chart-y-axis"
              className="nums relative text-caption text-fg-subtle"
              style={{ height }}
            >
              {/* Sizes the column to its widest label; the labels themselves sit on their gridlines. */}
              <span className="invisible block h-0 overflow-hidden">{widest}</span>
              {!empty &&
                ticks.map((value) => (
                  <span key={value} className="absolute right-0 -translate-y-1/2" style={{ top: `${y(value)}%` }}>
                    {tick(value)}
                  </span>
                ))}
            </div>
          )}

          <div
            ref={plotRef}
            data-slot="chart-plot"
            role="slider"
            tabIndex={empty ? -1 : 0}
            aria-label={label}
            aria-describedby={`${id}-table`}
            aria-orientation="horizontal"
            aria-valuemin={0}
            aria-valuemax={Math.max(0, last)}
            aria-valuenow={index < 0 ? Math.max(0, last) : index}
            aria-valuetext={count ? describe(index < 0 ? last : index) : labels.noData}
            onPointerMove={(event) => {
              if (!count) return;
              const at = pointAt(event);
              setActive(String(data[at][x]));
              const start = drag.current;
              if (start && (start.moved || Math.abs(event.clientX - start.x) > DRAG)) {
                start.moved = true;
                setRange([start.at, at]);
              }
            }}
            onPointerDown={(event) => {
              if (!count) return;
              const at = pointAt(event);
              setActive(String(data[at][x]));
              // Touch keeps scrubbing; choosing a range there would fight scrolling.
              if (onRangeSelect && event.pointerType !== "touch") {
                drag.current = { x: event.clientX, at, moved: false };
                event.currentTarget.setPointerCapture(event.pointerId);
              }
            }}
            onPointerUp={() => {
              if (drag.current?.moved && range) choose(range);
            }}
            onPointerLeave={() => {
              if (!drag.current) setActive(null);
            }}
            onPointerCancel={() => {
              drag.current = null;
              setRange(null);
              setActive(null);
            }}
            onLostPointerCapture={() => {
              // Released outside: the drag still counts, but the cursor goes.
              setTimeout(() => {
                drag.current = null;
              });
            }}
            onBlur={() => {
              setRange(null);
              if (local) setActive(null);
            }}
            onClick={(event) => {
              // A drag ends in a click too; only a press that stayed put picks a row.
              if (!count || drag.current?.moved) return;
              onPick?.(String(data[pointAt(event)][x]));
            }}
            onKeyDown={onKeyDown}
            className={cn(
              "focus-ring relative touch-pan-y rounded-mark",
              onPick && "cursor-pointer",
              onRangeSelect && "cursor-crosshair select-none",
              // Refetching keeps the last frame, dimmed, so nothing jumps or flashes.
              loading && count > 0 && "opacity-50",
            )}
            style={{ height }}
          >
            {loading && !count ? (
              <Skeleton className="size-full" />
            ) : empty ? (
              <div className="grid size-full place-items-center rounded-control border border-dashed border-border text-body text-fg-subtle">
                {labels.noData}
              </div>
            ) : (
              <>
                {grid && (
                  <svg
                    aria-hidden
                    data-slot="chart-grid"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="absolute inset-0 size-full overflow-visible"
                  >
                    {ticks.map((value) => (
                      <line
                        key={value}
                        x1="0"
                        x2="100"
                        y1={y(value)}
                        y2={y(value)}
                        vectorEffect="non-scaling-stroke"
                        stroke={value === 0 && zero ? "var(--qui-border-strong)" : "var(--qui-border)"}
                      />
                    ))}
                  </svg>
                )}

                {drawnBars.length > 0 &&
                  data.map((row, i) => {
                    const stackBars = drawnBars.some(stackedHere);
                    // Side by side, each bar takes room by how present it is, so one leaving narrows
                    // while the rest slide together. A bar is at most 24px wide, with 2px between.
                    const weights = drawnBars.map(presenceOf);
                    const room = weights.reduce((sum, w) => sum + w, 0);
                    const unit = `min(24px, (100% - ${Math.max(0, room - 1) * 2}px) / ${Math.max(room, 1)})`;
                    let before = 0;
                    const columns = stackBars
                      ? [
                          {
                            key: "stack",
                            items: drawnBars,
                            left: "calc(50% - min(24px, 100%) / 2)",
                            width: "min(24px, 100%)",
                          },
                        ]
                      : drawnBars.map((item, k) => {
                          const left = `calc(50% - (${room} * ${unit} + ${Math.max(0, room - 1) * 2}px) / 2 + ${before} * (${unit} + 2px))`;
                          before += weights[k];
                          return { key: item.key, items: [item], left, width: `calc(${weights[k]} * ${unit})` };
                        });
                    return (
                      <div
                        key={nameOf(i)}
                        aria-hidden
                        // Bars arrive growing up from the baseline, a few milliseconds apart.
                        className="motion-arrive absolute inset-y-0"
                        style={
                          {
                            left: `${(i / count) * 100}%`,
                            width: `${100 / count}%`,
                            paddingInline: `${15 / count}%`,
                            transformOrigin: `50% ${base}%`,
                            "--arrive-scale": "1 0.85",
                            "--arrive-from": "0 0",
                            "--arrive-delay": `${Math.min(i, 12) * 8}ms`,
                          } as CSSProperties
                        }
                      >
                        <div className="relative h-full">
                          {columns.map((column) => {
                            // Parts with no height left, like a hidden one that has glided away, take no room.
                            const parts = column.items.filter((item) => {
                              const [from, to] = spans.get(item.key)?.[i] ?? [0, numberAt(drawn[i], item.key) ?? 0];
                              return Math.abs(y(from) - y(to)) > 0.05;
                            });
                            return (
                              <div
                                key={column.key}
                                className={cn(
                                  "motion-lift absolute inset-y-0",
                                  index >= 0 && index !== i && "opacity-55",
                                  partial && i === last && "opacity-45",
                                )}
                                style={{ left: column.left, width: column.width }}
                              >
                                {parts.map((item, k, group) => {
                                  const value = numberAt(drawn[i], item.key) ?? 0;
                                  const [from, to] = spans.get(item.key)?.[i] ?? ([0, value] as const);
                                  const top = y(Math.max(from, to));
                                  const bottom = y(Math.min(from, to));
                                  const below = to < from;
                                  const sameSide = (other: ChartSeries) =>
                                    (numberAt(row, other.key) ?? 0) < 0 === below;
                                  // The outermost part on its side is rounded; any part resting on another leaves a 2px gap.
                                  const outer = !group.slice(k + 1).some(sameSide);
                                  const resting = stackBars && group.slice(0, k).some(sameSide);
                                  return (
                                    <span
                                      key={item.key}
                                      data-slot="chart-bar"
                                      className={cn(
                                        "motion-lift absolute inset-x-0",
                                        emphasis && emphasis !== item.key && "opacity-25",
                                        outer && (below ? "rounded-b-mark" : "rounded-t-mark"),
                                      )}
                                      style={{
                                        background: colorOf(item),
                                        top: resting && below ? `calc(${top}% + 2px)` : `${top}%`,
                                        height: resting ? `max(0px, calc(${bottom - top}% - 2px))` : `${bottom - top}%`,
                                      }}
                                    />
                                  );
                                })}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}

                {drawnLines.length > 0 && (
                  <svg
                    aria-hidden
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    // Lines and areas arrive rising a few pixels into place.
                    className="motion-arrive pointer-events-none absolute inset-0 size-full overflow-visible"
                    style={{ "--arrive-from": "0 6px", "--arrive-delay": "40ms" } as CSSProperties}
                  >
                    {fill === "gradient" && (
                      <defs>
                        {drawnLines.map((item, k) => (
                          <linearGradient key={item.key} id={gradientId(k)} x1="0" x2="0" y1="0" y2="1">
                            <stop offset="0" stopColor={colorOf(item)} stopOpacity={0.22} />
                            <stop offset="1" stopColor={colorOf(item)} stopOpacity={0.02} />
                          </linearGradient>
                        ))}
                      </defs>
                    )}
                    {drawnLines.map((item, k) => {
                      const color = colorOf(item);
                      const top = data.map((_, i) => topOf(item, i));
                      const parts = spans.get(item.key);
                      // The last stretch of the line, drawn dashed when the last row is still being counted.
                      const runs = runsOf(top);
                      const final = runs[runs.length - 1];
                      const segments = runs.map((run) => segmentsOf(run.points, curve));
                      const open =
                        partial && final && final.start + final.points.length - 1 === last && final.points.length > 1;
                      const tail = open ? segments[segments.length - 1].slice(curve === "step" ? -2 : -1) : [];
                      const solid = runs
                        .map((run, r) => {
                          const own = segments[r];
                          return `M${pt(run.points[0])}${forward(r === runs.length - 1 && open ? own.slice(0, own.length - tail.length) : own)}`;
                        })
                        .join("");
                      let area = "";
                      if (kindOf(item) === "area" && count > 1) {
                        if (parts) {
                          const roof: Point[] = parts.map(([, end], i) => [xAt(i), y(end)]);
                          const floor: Point[] = parts.map(([start], i) => [xAt(i), y(start)]);
                          area = `M${pt(roof[0])}${forward(segmentsOf(roof, curve))}L${pt(floor[last])}${backward(segmentsOf(floor, curve))}Z`;
                        } else
                          area = runs
                            .map(
                              (run, r) =>
                                `M${pt(run.points[0])}${forward(segments[r])}L${pt([run.points[run.points.length - 1][0], base])}L${pt([run.points[0][0], base])}Z`,
                            )
                            .join("");
                      }
                      return (
                        // A line leaving fades by how present it still is; the legend's emphasis eases inside.
                        <g key={item.key} opacity={presenceOf(item)}>
                          <g className={cn("motion-lift", emphasis && emphasis !== item.key && "opacity-25")}>
                            {area && (
                              <path
                                data-slot="chart-area"
                                d={area}
                                fill={fill === "gradient" ? `url(#${gradientId(k)})` : color}
                                fillOpacity={fill === "gradient" ? 1 : 0.1}
                              />
                            )}
                            {item.previous && !parts && (
                              <path
                                d={linePath(drawn.map((row) => numberAt(row, item.previous)))}
                                fill="none"
                                stroke={color}
                                strokeOpacity={0.45}
                                strokeWidth={1.5}
                                strokeDasharray="4 4"
                                vectorEffect="non-scaling-stroke"
                              />
                            )}
                            <path
                              data-slot="chart-line"
                              d={solid}
                              fill="none"
                              stroke={color}
                              strokeWidth={2}
                              strokeLinejoin="round"
                              strokeLinecap="round"
                              vectorEffect="non-scaling-stroke"
                            />
                            {tail.length > 0 && (
                              <path
                                d={`M${pt(tail[0].from)}${forward(tail)}`}
                                fill="none"
                                stroke={color}
                                strokeWidth={2}
                                strokeDasharray="4 4"
                                vectorEffect="non-scaling-stroke"
                              />
                            )}
                          </g>
                        </g>
                      );
                    })}
                  </svg>
                )}

                {references.map((item) =>
                  item.to === undefined ? (
                    <div
                      key={item.label}
                      aria-hidden
                      data-slot="chart-reference"
                      className="pointer-events-none absolute inset-x-0 h-px bg-fg-muted"
                      style={{ top: `${y(item.value)}%` }}
                    >
                      <span className="absolute right-0 bottom-1 bg-surface px-1 text-caption whitespace-nowrap text-fg-muted">
                        {item.label} {text(item.value)}
                      </span>
                    </div>
                  ) : (
                    <div
                      key={item.label}
                      aria-hidden
                      data-slot="chart-reference"
                      className="pointer-events-none absolute inset-x-0 bg-[color-mix(in_oklab,var(--qui-fg)_5%,transparent)]"
                      style={{
                        top: `${y(Math.max(item.value, item.to))}%`,
                        height: `${Math.abs(y(item.value) - y(item.to))}%`,
                      }}
                    >
                      <span className="absolute top-1 right-1 text-caption whitespace-nowrap text-fg-muted">
                        {item.label}
                      </span>
                    </div>
                  ),
                )}

                {placed.map((note) => {
                  const point = note.from === note.to && !bars;
                  const left = point ? xAt(note.from) : edge(note.from, -1);
                  const right = point ? left : edge(note.to, 1);
                  return (
                    <div
                      key={`${note.x}-${note.label}`}
                      aria-hidden
                      data-slot="chart-note"
                      className={cn(
                        "pointer-events-none absolute inset-y-0",
                        point
                          ? "w-px -translate-x-1/2 bg-fg-subtle/60"
                          : "bg-[color-mix(in_oklab,var(--qui-fg)_5%,transparent)]",
                      )}
                      style={{
                        left: `${left}%`,
                        width: point ? undefined : `${right - left}%`,
                      }}
                    >
                      {point && (
                        <span className="absolute top-0 left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-fg-muted" />
                      )}
                    </div>
                  );
                })}

                {range && (
                  <div
                    aria-hidden
                    data-slot="chart-range"
                    className="pointer-events-none absolute inset-y-0 border-x border-fg-subtle bg-[color-mix(in_oklab,var(--qui-fg)_8%,transparent)]"
                    style={{
                      left: `${edge(Math.min(...range), -1)}%`,
                      width: `${edge(Math.max(...range), 1) - edge(Math.min(...range), -1)}%`,
                    }}
                  />
                )}

                {index >= 0 && (
                  <>
                    {/* Bars mark the row by dimming the others; lines need a line to show where they are read. */}
                    {!bars && (
                      <span
                        aria-hidden
                        className="absolute inset-y-0 w-px -translate-x-1/2 bg-border-strong"
                        style={{ left: `${xAt(index)}%` }}
                      />
                    )}
                    {lineSeries.map((item) => {
                      const value = topOf(item, index);
                      if (value === null) return null;
                      return (
                        <span
                          key={item.key}
                          aria-hidden
                          className="motion-appear absolute size-2 -translate-1/2 rounded-full ring-2 ring-surface"
                          style={{
                            left: `${xAt(index)}%`,
                            top: `${y(value)}%`,
                            background: colorOf(item),
                          }}
                        />
                      );
                    })}
                  </>
                )}

                {index >= 0 && local && tooltip !== false && (
                  <div
                    aria-hidden
                    data-slot="chart-tooltip"
                    className="motion-appear pointer-events-none absolute top-2 z-10 flex min-w-36 flex-col gap-1 rounded-control border border-border bg-surface-raised px-3 py-2 text-caption shadow-float"
                    style={
                      {
                        "--appear-scale": 0.97,
                        left: `${xAt(index)}%`,
                        translate: xAt(index) > 55 ? "calc(-100% - 12px) 0" : "12px 0",
                      } as CSSProperties
                    }
                  >
                    {range ? (
                      <span className="text-fg-muted">
                        {`${nameOf(Math.min(...range))} to ${nameOf(Math.max(...range))}, ${Math.abs(range[1] - range[0]) + 1} ${labels.rows}`}
                      </span>
                    ) : typeof tooltip === "function" ? (
                      tooltip(pointOf(index))
                    ) : (
                      <>
                        <span className="text-fg-muted">{nameOf(index)}</span>
                        {/* Names on the left, values lined up on the right, so they compare at a glance. */}
                        <span className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-x-2 gap-y-1 whitespace-nowrap">
                          {shown.map((item) => {
                            const value = numberAt(data[index], item.key);
                            const before = numberAt(data[index], item.previous);
                            const share = percent ? shareOf(item, index) : null;
                            return (
                              <span key={item.key} className="contents">
                                <span
                                  className={cn(
                                    "shrink-0",
                                    kindOf(item) === "line" ? "h-0.5 w-3 rounded-full" : "size-2 rounded-hair",
                                  )}
                                  style={{ background: colorOf(item) }}
                                />
                                <span className="pr-2 text-fg-muted">{item.label}</span>
                                <span className="nums text-right font-semibold text-fg">
                                  {value === null ? "" : text(value)}
                                </span>
                                <span className="nums text-right text-fg-subtle">
                                  {share !== null
                                    ? asPercent(share)
                                    : before !== null
                                      ? `${labels.previous} ${text(before)}`
                                      : ""}
                                </span>
                              </span>
                            );
                          })}
                          {total(index) !== null && (
                            <span className="contents">
                              <span className="col-span-2 border-t border-border pt-1 text-fg-muted">
                                {labels.total}
                              </span>
                              <span className="nums border-t border-border pt-1 text-right font-semibold text-fg">
                                {text(total(index) as number)}
                              </span>
                              <span className="border-t border-border pt-1" />
                            </span>
                          )}
                        </span>
                        {notesAt(index).map((note) => (
                          <span
                            key={note.label}
                            className="mt-0.5 flex items-center gap-2 border-t border-border pt-1.5 text-fg-muted"
                          >
                            <span className="size-1.5 shrink-0 rounded-full bg-fg-muted" />
                            {note.label}
                          </span>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {xAxis && (
            <>
              {yAxis && <span />}
              <div aria-hidden data-slot="chart-x-axis" className="relative h-4 text-caption text-fg-subtle">
                {dates.map((i, n) => (
                  <span
                    key={i}
                    className="absolute whitespace-nowrap"
                    style={{
                      left: `${xAt(i)}%`,
                      translate: bars ? "-50% 0" : n === 0 ? "0 0" : i === last ? "-100% 0" : "-50% 0",
                    }}
                  >
                    {String(data[i][x])}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* The same numbers for screen readers, always there. */}
      {/* Hidden in a box: a table is never narrower than its rows, so hidden on its own it would widen the page. */}
      <div className="sr-only">
        <table id={`${id}-table`}>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th>{xLabel}</th>
              {series.map((item) => (
                <th key={item.key}>{item.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row, i) => (
              <tr key={nameOf(i)}>
                <th>{nameOf(i)}</th>
                {series.map((item) => {
                  const value = numberAt(row, item.key);
                  return <td key={item.key}>{value === null ? "" : text(value)}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
