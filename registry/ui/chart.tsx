"use client";

import { type ComponentProps, type CSSProperties, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/registry/lib/cn";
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
};

const defaultLabels: ChartLabels = {
  noData: "No data",
  download: "Download CSV",
  table: "Table",
  partial: "so far",
  previous: "Before",
  rows: "days",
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

function axis(values: number[], zero: boolean) {
  let min = values.length ? Math.min(...values) : 0;
  let max = values.length ? Math.max(...values) : 1;
  if (zero) {
    min = Math.min(0, min);
    max = Math.max(0, max);
  }
  if (min === max) {
    max += Math.abs(max) || 1;
    if (!zero) min -= Math.abs(min) || 1;
  }
  const step = niceStep(max - min);
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let tick = low; tick <= high + step / 2; tick += step) ticks.push(Number(tick.toPrecision(12)));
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
  /** `line` for a level that moves, `area` for a total and its shape, `bar` for counts. Defaults to line. */
  type?: "line" | "area" | "bar";
  /** Stacks bars or areas into one total. */
  stacked?: boolean;
  /** How numbers read on the axis, the tooltip and the table. */
  format?: ChartFormat;
  /** Passed to `Intl.NumberFormat`. Fixed, so server and client agree. Defaults to en-US. */
  locale?: string;
  /** Starts the scale at zero. Defaults to true for bars and areas, which are read by their size, and false for lines. */
  zero?: boolean;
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
  stacked = false,
  format,
  locale = "en-US",
  zero = type !== "line",
  height = 240,
  active: controlled,
  onActiveChange,
  onPick,
  onRangeSelect,
  references = [],
  notes = [],
  table,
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
  const bars = type === "bar";
  const stack = stacked && type !== "line";

  // Running totals per row, for stacks: base[i][k] is where series k starts.
  const totals = data.map((row) => {
    let sum = 0;
    return shown.map((item) => {
      const start = sum;
      sum += numberAt(row, item.key) ?? 0;
      return [start, sum] as const;
    });
  });
  const values = [...references.flatMap((item) => (item.to === undefined ? [item.value] : [item.value, item.to]))];
  values.push(
    ...((stack
      ? totals.flatMap((row) => row.map(([, end]) => end))
      : data.flatMap((row) =>
          shown.flatMap((item) => [numberAt(row, item.key), numberAt(row, item.previous)].filter((v) => v !== null)),
        )) as number[]),
  );
  const { low, high, ticks } = axis(values, zero);
  const y = (value: number) => 100 - ((value - low) / (high - low)) * 100;
  const xAt = (i: number) => (bars ? ((i + 0.5) / count) * 100 : count === 1 ? 50 : (i / last) * 100);
  const base = y(Math.max(low, Math.min(0, high)));

  const compact = Math.max(Math.abs(low), Math.abs(high)) >= 10_000;
  const tick = (value: number) =>
    typeof format === "function"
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
    if (last - dates[dates.length - 1] < every / 2) dates.pop();
    dates.push(last);
  }

  const index = active === null ? -1 : data.findIndex((row) => String(row[x]) === active);
  const position = (name: string) => data.findIndex((row) => String(row[x]) === name);
  // Notes placed on rows; ones naming a row the data does not have are left out.
  const placed = notes
    .map((note) => {
      const from = position(note.x);
      const to = note.to === undefined ? from : position(note.to);
      return { ...note, from: Math.min(from, to), to: Math.max(from, to) };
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

  const linePath = (points: (number | null)[]) => {
    let d = "";
    let pen = false;
    points.forEach((value, i) => {
      if (value === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${xAt(i)} ${y(value)}`;
      pen = true;
    });
    return d;
  };

  const legend = series.length > 1;
  const tableOn = table ?? legend;
  const empty = !count && !loading;

  return (
    <figure
      data-slot="chart"
      aria-busy={loading || undefined}
      className={cn("flex flex-col gap-3", className)}
      {...props}
    >
      {(legend || tableOn) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[calc(var(--qui-text)-0.0625rem)]">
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
                  className={cn(
                    "focus-ring motion-control flex items-center gap-1.5 rounded-sm text-fg-muted hover:text-fg",
                    off && "text-fg-subtle line-through",
                  )}
                >
                  <span
                    aria-hidden
                    className={cn("shrink-0", type === "line" ? "h-0.5 w-3 rounded-full" : "size-2.5 rounded-[2px]")}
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
                  className="focus-ring motion-control rounded-sm text-fg-muted hover:text-fg"
                >
                  {labels.download}
                </button>
              )}
              <button
                type="button"
                aria-pressed={view === "table"}
                onClick={() => setView(view === "table" ? "chart" : "table")}
                className="focus-ring motion-control rounded-sm text-fg-muted hover:text-fg aria-pressed:text-fg aria-pressed:underline"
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
        <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2">
          {/* Note names get their own strip, so they never sit on a gridline or under the tooltip. */}
          {placed.length > 0 && !empty && (
            <>
              <span />
              <div aria-hidden className="relative -mb-1 h-4 text-xs text-fg-muted">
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
          <div aria-hidden className="nums relative text-xs text-fg-subtle" style={{ height }}>
            {/* Sizes the column to its widest label; the labels themselves sit on their gridlines. */}
            <span className="invisible block h-0 overflow-hidden">{widest}</span>
            {!empty &&
              ticks.map((value) => (
                <span key={value} className="absolute right-0 -translate-y-1/2" style={{ top: `${y(value)}%` }}>
                  {tick(value)}
                </span>
              ))}
          </div>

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
              "focus-ring relative touch-pan-y rounded-sm",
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
              <div className="grid size-full place-items-center rounded-control border border-dashed border-border text-(length:--qui-text) text-fg-subtle">
                {labels.noData}
              </div>
            ) : (
              <>
                <svg
                  aria-hidden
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
                  {!bars &&
                    shown.map((item, k) => {
                      const color = colorOf(item);
                      const top = data.map((row, i) => (stack ? totals[i][k][1] : numberAt(row, item.key)));
                      const line = linePath(top);
                      const floor = stack
                        ? data.map((_, i) => `L${xAt(last - i)} ${y(totals[last - i][k][0])}`).join("")
                        : `L${xAt(last)} ${base}L${xAt(0)} ${base}`;
                      const solid = partial && count > 1 ? linePath(top.slice(0, -1)) : line;
                      return (
                        <g key={item.key}>
                          {type === "area" && count > 1 && (
                            <path d={`${linePath(top.map((v) => v ?? 0))}${floor}Z`} fill={color} opacity={0.1} />
                          )}
                          {item.previous && !stack && (
                            <path
                              d={linePath(data.map((row) => numberAt(row, item.previous)))}
                              fill="none"
                              stroke={color}
                              strokeOpacity={0.45}
                              strokeWidth={1.5}
                              strokeDasharray="4 4"
                              vectorEffect="non-scaling-stroke"
                            />
                          )}
                          <path
                            d={solid}
                            fill="none"
                            stroke={color}
                            strokeWidth={2}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            vectorEffect="non-scaling-stroke"
                          />
                          {partial && count > 1 && top[last] !== null && top[last - 1] !== null && (
                            <path
                              d={`M${xAt(last - 1)} ${y(top[last - 1] as number)}L${xAt(last)} ${y(top[last] as number)}`}
                              fill="none"
                              stroke={color}
                              strokeWidth={2}
                              strokeDasharray="4 4"
                              vectorEffect="non-scaling-stroke"
                            />
                          )}
                        </g>
                      );
                    })}
                </svg>

                {bars &&
                  data.map((row, i) => (
                    <div
                      key={nameOf(i)}
                      aria-hidden
                      className="absolute inset-y-0 flex justify-center gap-0.5"
                      style={{
                        left: `${(i / count) * 100}%`,
                        width: `${100 / count}%`,
                        paddingInline: `${15 / count}%`,
                      }}
                    >
                      {(stack ? [null] : shown).map((single) => (
                        <div
                          key={single?.key ?? "stack"}
                          className={cn(
                            "relative h-full max-w-6 flex-1",
                            index >= 0 && index !== i && "opacity-55",
                            partial && i === last && "opacity-45",
                          )}
                        >
                          {(single ? [single] : shown).map((item) => {
                            const k = shown.indexOf(item);
                            const value = numberAt(row, item.key) ?? 0;
                            const [from, to] = stack ? totals[i][k] : ([0, value] as const);
                            const top = y(Math.max(from, to));
                            const bottom = y(Math.min(from, to));
                            const below = to < from;
                            const topmost = !stack || k === shown.length - 1;
                            return (
                              <span
                                key={item.key}
                                className={cn(
                                  "absolute inset-x-0",
                                  topmost && (below ? "rounded-b-[4px]" : "rounded-t-[4px]"),
                                )}
                                style={{
                                  background: colorOf(item),
                                  top: `${top}%`,
                                  // A 2px surface gap between stacked parts, never at the baseline.
                                  height: stack && k > 0 ? `calc(${bottom - top}% - 2px)` : `${bottom - top}%`,
                                }}
                              />
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  ))}

                {references.map((item) =>
                  item.to === undefined ? (
                    <div
                      key={item.label}
                      aria-hidden
                      data-slot="chart-reference"
                      className="pointer-events-none absolute inset-x-0 h-px bg-fg-muted"
                      style={{ top: `${y(item.value)}%` }}
                    >
                      <span className="absolute right-0 bottom-1 bg-surface px-1 text-xs whitespace-nowrap text-fg-muted">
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
                      <span className="absolute top-1 right-1 text-xs whitespace-nowrap text-fg-muted">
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

                {index >= 0 && !bars && (
                  <>
                    <span
                      aria-hidden
                      className="absolute inset-y-0 w-px -translate-x-1/2 bg-border-strong"
                      style={{ left: `${xAt(index)}%` }}
                    />
                    {shown.map((item, k) => {
                      const value = stack ? totals[index][k][1] : numberAt(data[index], item.key);
                      if (value === null) return null;
                      return (
                        <span
                          key={item.key}
                          aria-hidden
                          className="absolute size-2 -translate-1/2 rounded-full ring-2 ring-surface"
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

                {index >= 0 && local && (
                  <div
                    aria-hidden
                    data-slot="chart-tooltip"
                    className="pointer-events-none absolute top-2 z-10 flex min-w-36 flex-col gap-1 rounded-control border border-border bg-surface-raised px-3 py-2 text-xs shadow-float"
                    style={
                      {
                        left: `${xAt(index)}%`,
                        translate: xAt(index) > 55 ? "calc(-100% - 12px) 0" : "12px 0",
                      } as CSSProperties
                    }
                  >
                    <span className="text-fg-muted">
                      {range
                        ? `${nameOf(Math.min(...range))} to ${nameOf(Math.max(...range))}, ${Math.abs(range[1] - range[0]) + 1} ${labels.rows}`
                        : nameOf(index)}
                    </span>
                    {!range &&
                      shown.map((item) => {
                        const value = numberAt(data[index], item.key);
                        const before = numberAt(data[index], item.previous);
                        return (
                          <span key={item.key} className="flex items-center gap-2 whitespace-nowrap">
                            <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: colorOf(item) }} />
                            <span className="nums font-semibold text-fg">{value === null ? "" : text(value)}</span>
                            <span className="text-fg-muted">{item.label}</span>
                            {before !== null && (
                              <span className="nums ml-auto pl-2 text-fg-subtle">
                                {labels.previous} {text(before)}
                              </span>
                            )}
                          </span>
                        );
                      })}
                    {!range &&
                      notesAt(index).map((note) => (
                        <span
                          key={note.label}
                          className="mt-0.5 flex items-center gap-2 border-t border-border pt-1.5 text-fg-muted"
                        >
                          <span className="size-1.5 shrink-0 rounded-full bg-fg-muted" />
                          {note.label}
                        </span>
                      ))}
                  </div>
                )}
              </>
            )}
          </div>

          <span />
          <div aria-hidden className="relative h-4 text-xs text-fg-subtle">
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
        </div>
      )}

      {/* The same numbers for screen readers, always there. */}
      <table id={`${id}-table`} className="sr-only">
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
    </figure>
  );
}
