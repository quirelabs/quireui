"use client";

import {
  type ComponentProps,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useArrive } from "@/registry/lib/arrive";
import { cn } from "@/registry/lib/cn";
import { addDays, firstDayOfWeek, type PlainDate, weekday } from "@/registry/lib/dates";
import { ScrollArea } from "@/registry/ui/scroll-area";
import { Skeleton } from "@/registry/ui/skeleton";

export type ActivityDay = {
  /** The day, as YYYY-MM-DD. Days you leave out count as zero. */
  date: PlainDate;
  /** How much happened that day, like deploys or signups. */
  value: number;
};

/** Options for `Intl.NumberFormat`, or your own function. */
export type ActivityFormat = Intl.NumberFormatOptions | ((value: number) => string);

export type ActivityHeatmapLabels = {
  less: string;
  more: string;
  /** The line over the grid, given the total already written out with its unit. */
  total: (count: string) => string;
  /** With `streaks`. */
  longest: (days: number) => string;
  current: (days: number) => string;
  /** A range being read, like "Mar 3 to Mar 16". */
  range: (from: string, to: string) => string;
  /** The legend's swatches, for screen readers. */
  level: (from: string, to: string | null) => string;
  /** The table of months, for screen readers. */
  month: string;
  busiest: string;
  noData: string;
};

const defaultLabels: ActivityHeatmapLabels = {
  less: "Less",
  more: "More",
  total: (count) => `${count} in total`,
  longest: (days) => `Longest streak ${days} ${days === 1 ? "day" : "days"}`,
  current: (days) => `current ${days}`,
  range: (from, to) => `${from} to ${to}`,
  level: (from, to) => (to === null ? `${from} or more` : from === to ? from : `${from} to ${to}`),
  month: "Month",
  busiest: "Busiest day",
  noData: "No data",
};

export type ActivityHeatmapProps = Omit<ComponentProps<"figure">, "children"> & {
  /** Names the grid for screen readers, like "Deploys in the last year". */
  label: string;
  /** The days with activity, in any order. */
  days: ActivityDay[];
  /** The first day shown. Defaults to 52 weeks before `to`. */
  from?: PlainDate;
  /** The last day shown. Defaults to the latest day in `days`. */
  to?: PlainDate;
  /** What is counted, like `{ one: "deploy", other: "deploys" }`, for the readout and the total. */
  unit?: { one: string; other: string };
  /** How counts read. */
  format?: ActivityFormat;
  /** Passed to `Intl.NumberFormat` and the date names. Defaults to en-US. */
  locale?: string;
  /** 0 for Sunday, 1 for Monday. Defaults to the locale's first day. */
  weekStartsOn?: number;
  /** The highest count of levels 1 to 3; above the last is level 4. Defaults to quartiles of the active days, so one huge day cannot wash out the rest. */
  thresholds?: [number, number, number];
  /** The hue the levels are made of. Defaults to the first chart colour. */
  color?: string;
  /** Adds the longest streak of active days, and the one running at the end. */
  streaks?: boolean;
  /** Adds each weekday's total at the end of its row, the busiest one marked. */
  weekdays?: boolean;
  /** Anything at the end of the line over the grid, like a year switch. */
  actions?: ReactNode;
  /** The day being read, when you control it, so a chart beside the grid can follow. */
  active?: PlainDate | null;
  /** Called as the day being read changes, or with null when it is let go. */
  onActiveChange?: (date: PlainDate | null) => void;
  /** Called with a day when it is clicked or chosen with Enter. */
  onPick?: (date: PlainDate) => void;
  /** Lets a drag across days, or Shift with the arrow keys and Enter, choose a range, like the page's dates. */
  onRangeSelect?: (from: PlainDate, to: PlainDate) => void;
  /** Holds the grid's place while the days load. */
  loading?: boolean;
  /** Replaces the grid's words, for other languages. */
  labels?: Partial<ActivityHeatmapLabels>;
};

const LEVELS = [0, 26, 48, 72, 100]; // how much of the hue each level holds; level 0 is a quiet grey
const DRAG = 4; // pixels a press has to move before it selects a range rather than picking a day

const quantile = (sorted: number[], q: number) => {
  if (!sorted.length) return 0;
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.min(sorted.length - 1, low + 1)] - sorted[low]) * (at - low);
};

/**
 * Activity per day, a column per week, like deploys or signups over a year. Point at a day, or
 * arrow to it, to read it; drag across days to choose a range. Levels follow the spread of the
 * days, so one busy launch day does not turn the rest of the year pale.
 */
export function ActivityHeatmap({
  label,
  days,
  from: fromProp,
  to: toProp,
  unit,
  format,
  locale = "en-US",
  weekStartsOn: weekStartsOnProp,
  thresholds: thresholdsProp,
  color = "var(--qui-chart-1)",
  streaks = false,
  weekdays = false,
  actions,
  active: controlled,
  onActiveChange,
  onPick,
  onRangeSelect,
  loading = false,
  labels: customLabels,
  className,
  ...props
}: ActivityHeatmapProps) {
  const labels = { ...defaultLabels, ...customLabels };
  const id = useId().replace(/[^\w-]/g, "");
  const scroller = useRef<HTMLDivElement>(null);
  const [own, setOwn] = useState<PlainDate | null>(null);
  // The grid arrives once, rising into place, when it first scrolls into view.
  const { ref: arriveRef, arriving } = useArrive<HTMLElement>();
  const [level, setLevel] = useState<number | null>(null);
  const [range, setRange] = useState<[PlainDate, PlainDate] | null>(null);
  const drag = useRef<{ x: number; y: number; at: PlainDate; moved: boolean } | null>(null);

  // The newest week is the one people look for, so a grid too wide for its space starts scrolled to it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once the days are in, and again when the range moves
  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollLeft = element.scrollWidth;
  }, [loading, toProp, days.length]);

  const values = new Map<PlainDate, number>();
  for (const day of days) values.set(day.date, (values.get(day.date) ?? 0) + day.value);
  const latest = days.reduce<PlainDate | null>((max, day) => (max === null || day.date > max ? day.date : max), null);
  const to = toProp ?? latest;

  const text = (value: number) =>
    typeof format === "function" ? format(value) : new Intl.NumberFormat(locale, format).format(value);
  const counted = (value: number) =>
    unit
      ? `${text(value)} ${new Intl.PluralRules(locale).select(value) === "one" ? unit.one : unit.other}`
      : text(value);
  const dayName = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const shortName = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  const monthName = new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" });
  const longMonth = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const weekdayName = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  const asDate = (date: PlainDate) => new Date(`${date}T00:00:00Z`);

  if (loading || !to) {
    return (
      <figure
        data-slot="activity-heatmap"
        aria-label={label}
        aria-busy={loading || undefined}
        className={className}
        {...props}
      >
        {loading ? (
          <Skeleton className="h-36 w-full rounded-[4px]" />
        ) : (
          <div className="grid min-h-24 place-items-center text-(length:--qui-text) text-fg-subtle">
            {labels.noData}
          </div>
        )}
      </figure>
    );
  }

  const start = weekStartsOnProp ?? firstDayOfWeek(locale);
  const from = fromProp ?? addDays(to, -364);
  // The grid starts on the week holding `from`, so every column is a whole week.
  const gridStart = addDays(from, -((weekday(from) - start + 7) % 7));
  const list: PlainDate[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) list.push(date);
  const columnOf = (date: PlainDate) =>
    Math.round((asDate(date).getTime() - asDate(gridStart).getTime()) / 86_400_000 / 7 - 0.49);
  const rowOf = (date: PlainDate) => (weekday(date) - start + 7) % 7;
  const weeks = columnOf(to) + 1;
  const countOn = (date: PlainDate) => values.get(date) ?? 0;

  const active = list.filter((date) => countOn(date) > 0).map(countOn);
  const sorted = [...active].sort((a, b) => a - b);
  const thresholds = thresholdsProp ?? [quantile(sorted, 0.25), quantile(sorted, 0.5), quantile(sorted, 0.75)];
  const levelOf = (value: number) =>
    value <= 0 ? 0 : value <= thresholds[0] ? 1 : value <= thresholds[1] ? 2 : value <= thresholds[2] ? 3 : 4;
  const fill = (step: number) =>
    step === 0
      ? "color-mix(in oklab, var(--qui-fg) 7%, var(--qui-surface))"
      : `color-mix(in oklab, ${color} ${LEVELS[step]}%, var(--qui-surface))`;

  const total = list.reduce((sum, date) => sum + countOn(date), 0);

  // Streaks: the longest run of active days, and the run that reaches the last day.
  let longest = 0;
  let run = 0;
  for (const date of list) {
    run = countOn(date) > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  const current = run;

  const weekdayTotals = Array.from({ length: 7 }, (_, row) =>
    list.filter((date) => rowOf(date) === row).reduce((sum, date) => sum + countOn(date), 0),
  );
  const busiestRow = weekdayTotals.indexOf(Math.max(...weekdayTotals));

  const activeDate = controlled !== undefined ? controlled : own;
  const reading = activeDate && activeDate >= from && activeDate <= to ? activeDate : null;
  const setActive = (date: PlainDate | null) => {
    setOwn(date);
    onActiveChange?.(date);
  };
  const ordered = (pair: [PlainDate, PlainDate]) => (pair[0] <= pair[1] ? pair : ([pair[1], pair[0]] as const));
  const inRange = (date: PlainDate) => {
    if (!range) return false;
    const [a, b] = ordered(range);
    return date >= a && date <= b;
  };
  const rangeTotal = () => {
    if (!range) return 0;
    const [a, b] = ordered(range);
    return list.filter((date) => date >= a && date <= b).reduce((sum, date) => sum + countOn(date), 0);
  };

  const describe = (date: PlainDate) => `${dayName.format(asDate(date))}: ${counted(countOn(date))}`;
  const cellId = (date: PlainDate) => `${id}-${date}`;

  const dateAt = (event: PointerEvent<HTMLElement>) =>
    (document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-date]") as HTMLElement | null)?.dataset
      .date ?? null;

  const choose = (pair: [PlainDate, PlainDate]) => {
    const [a, b] = ordered(pair);
    setRange(null);
    onRangeSelect?.(a, b);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const here = reading ?? to;
    const step = {
      ArrowUp: -1,
      ArrowDown: 1,
      ArrowLeft: -7,
      ArrowRight: 7,
      PageUp: -28,
      PageDown: 28,
    }[event.key];
    let next: PlainDate | null = null;
    if (step !== undefined) next = addDays(here, step);
    else if (event.key === "Home") next = from;
    else if (event.key === "End") next = to;
    if (next !== null) {
      event.preventDefault();
      const clamped = next < from ? from : next > to ? to : next;
      // Shift grows a range from where the cursor was, for choosing dates without a pointer.
      if (event.shiftKey && onRangeSelect) setRange([range ? range[0] : here, clamped]);
      else setRange(null);
      setActive(clamped);
      document.getElementById(cellId(clamped))?.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else if (event.key === "Enter" && range) {
      choose(range);
    } else if (event.key === "Enter" && reading) {
      onPick?.(reading);
    } else if (event.key === "Escape" && (reading || range)) {
      setRange(null);
      setActive(null);
    }
  };

  // Month names over the first week each month starts in, left out when the next comes too soon to fit.
  const months: { column: number; name: string }[] = [];
  for (const date of list)
    if (date === from || date.endsWith("-01")) {
      const column = columnOf(date === from ? date : date);
      const name = monthName.format(asDate(date));
      const last = months[months.length - 1];
      if (last && column - last.column < 3) {
        if (date !== from && months.length === 1 && last.column === 0) months.pop();
        else continue;
      }
      if (!months.some((month) => month.column === column)) months.push({ column, name });
    }

  // The months as a table, for screen readers: each month's total and busiest day.
  const monthRows = new Map<string, { total: number; best: PlainDate | null }>();
  for (const date of list) {
    const key = date.slice(0, 7);
    const row = monthRows.get(key) ?? { total: 0, best: null };
    row.total += countOn(date);
    if (countOn(date) > 0 && (row.best === null || countOn(date) > countOn(row.best))) row.best = date;
    monthRows.set(key, row);
  }

  const cell = "var(--activity-cell)";
  const readout = range
    ? `${labels.range(shortName.format(asDate(ordered(range)[0])), shortName.format(asDate(ordered(range)[1])))}: ${counted(rangeTotal())}`
    : reading
      ? describe(reading)
      : null;

  const legendLevels = [0, 1, 2, 3, 4].map((step) => {
    const low = step === 0 ? 0 : step === 1 ? 1 : Math.floor(thresholds[step - 2]) + 1;
    const high = step === 0 ? 0 : step === 4 ? null : Math.floor(thresholds[step - 1]);
    return { step, name: labels.level(text(low), high === null ? null : text(high)) };
  });

  return (
    <figure
      ref={arriveRef}
      data-slot="activity-heatmap"
      data-arriving={arriving || undefined}
      aria-label={label}
      className={cn("@container/activity flex flex-col gap-3", className)}
      style={
        {
          // Cells grow with the space, from 8 to 15 pixels; past that the grid scrolls. The side columns stay put.
          "--activity-cell": `clamp(8px, calc((100cqw - ${weekdays ? 5.25 : 2.5}rem) / ${weeks} - 2px), 15px)`,
        } as CSSProperties
      }
      {...props}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[calc(var(--qui-text)-0.0625rem)]">
        <span className="nums font-medium">{labels.total(counted(total))}</span>
        {streaks && (
          <span className="nums text-fg-muted">
            {labels.longest(longest)}, {labels.current(current)}
          </span>
        )}
        {actions && <span className="ml-auto flex items-center gap-2">{actions}</span>}
      </div>

      <div className="flex gap-1.5">
        {/* Weekday names beside the grid, outside its scroll, so they stay in view. */}
        <div
          aria-hidden
          className="grid shrink-0 gap-[2px] text-[10px] leading-none text-fg-muted"
          style={{ gridTemplateRows: `1rem repeat(7, ${cell})` }}
        >
          <span />
          {Array.from({ length: 7 }, (_, row) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the seven weekdays never reorder
            <span key={row} className="self-center">
              {row % 2 ? weekdayName.format(asDate(addDays(gridStart, row))) : ""}
            </span>
          ))}
        </div>
        {/* The scrolling element is the ARIA grid (a table laid out in week columns loses its table semantics in
            some browsers), so focus and its ring cover what is in view even when the year scrolls. */}
        <ScrollArea
          orientation="horizontal"
          // A slim bar that shows on hover or while scrolling, and a soft fade on an edge with more weeks.
          className={cn(
            "min-w-0 rounded-sm",
            "has-[[role=grid]:focus-visible]:outline-2 has-[[role=grid]:focus-visible]:outline-offset-2 has-[[role=grid]:focus-visible]:outline-ring",
          )}
          viewportClassName={cn(
            "pb-2 focus-visible:ring-0",
            onPick && "cursor-pointer",
            onRangeSelect && "select-none",
          )}
          viewportProps={{
            ref: scroller,
            role: "grid",
            tabIndex: 0,
            "aria-label": label,
            "aria-activedescendant": reading ? cellId(reading) : undefined,
            onKeyDown: onKeyDown,
            onBlur: () => {
              setRange(null);
              setActive(null);
            },
            onPointerMove: (event) => {
              const date = dateAt(event);
              if (date) setActive(date);
              const startDrag = drag.current;
              if (
                startDrag &&
                date &&
                (startDrag.moved || Math.hypot(event.clientX - startDrag.x, event.clientY - startDrag.y) > DRAG)
              ) {
                startDrag.moved = true;
                setRange([startDrag.at, date]);
              }
            },
            onPointerDown: (event) => {
              const date = dateAt(event);
              if (!date) return;
              setActive(date);
              // Touch keeps reading days; choosing a range there would fight scrolling.
              if (onRangeSelect && event.pointerType !== "touch") {
                drag.current = { x: event.clientX, y: event.clientY, at: date, moved: false };
                event.currentTarget.setPointerCapture(event.pointerId);
              }
            },
            onPointerUp: () => {
              if (drag.current?.moved && range) choose(range);
            },
            onLostPointerCapture: () => {
              setTimeout(() => {
                drag.current = null;
              });
            },
            onPointerLeave: () => {
              if (!drag.current) setActive(null);
            },
            onClick: (event) => {
              if (drag.current?.moved) return;
              const date = (event.target as HTMLElement).closest<HTMLElement>("[data-date]")?.dataset.date;
              if (date) onPick?.(date);
            },
          }}
        >
          <div
            className="motion-arrive grid w-max gap-[2px]"
            style={
              {
                gridTemplateColumns: `repeat(${weeks}, ${cell})`,
                gridTemplateRows: `1rem repeat(7, ${cell})`,
                "--arrive-from": "0 4px",
              } as CSSProperties
            }
          >
            {months.map((month) => (
              <span
                key={`${month.column}-${month.name}`}
                aria-hidden
                className="text-xs leading-4 whitespace-nowrap text-fg-muted"
                style={{ gridRow: 1, gridColumn: `${month.column + 1} / span 3` }}
              >
                {month.name}
              </span>
            ))}
            {Array.from({ length: 7 }, (_, row) => (
              // Each weekday is a row, for screen readers; on screen the cells sit in week columns.
              // biome-ignore lint/suspicious/noArrayIndexKey: the seven weekday rows never reorder
              // biome-ignore lint/a11y/useSemanticElements: rows of an ARIA grid, see above
              // biome-ignore lint/a11y/useFocusableInteractive: the grid holds focus and points at a day with aria-activedescendant
              <div key={row} role="row" className="contents">
                {list
                  .filter((date) => rowOf(date) === row)
                  .map((date) => {
                    const value = countOn(date);
                    const step = levelOf(value);
                    // A level picked in the legend, or a range being chosen, quiets everything else.
                    const lit = (level === null || level === step) && (!range || inRange(date));
                    return (
                      // biome-ignore lint/a11y/useSemanticElements: cells of an ARIA grid, see above
                      // biome-ignore lint/a11y/useFocusableInteractive: reached through the grid's aria-activedescendant
                      <div
                        key={date}
                        id={cellId(date)}
                        role="gridcell"
                        aria-label={describe(date)}
                        aria-selected={inRange(date) || date === reading}
                        data-date={date}
                        data-level={step}
                        className={cn(
                          // Colours ease to new data; other levels fade when one is picked out.
                          "motion-tint rounded-[2px]",
                          !lit && "opacity-25",
                          date === reading && !range && "outline-2 -outline-offset-1 outline-fg",
                        )}
                        style={{
                          gridRow: row + 2,
                          gridColumn: columnOf(date) + 1,
                          background: fill(step),
                        }}
                      />
                    );
                  })}
              </div>
            ))}
          </div>
        </ScrollArea>
        {weekdays && (
          <div
            aria-hidden
            className="grid shrink-0 gap-[2px] text-[10px] leading-none"
            style={{ gridTemplateRows: `1rem repeat(7, ${cell})` }}
          >
            <span />
            {weekdayTotals.map((sum, row) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: the seven weekdays never reorder
                key={row}
                className={cn(
                  "nums self-center text-right",
                  row === busiestRow && sum > 0 ? "font-semibold text-fg" : "text-fg-subtle",
                )}
              >
                {text(sum)}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-fg-muted">
        {/* What the pointer or the keys are on; the cells tell screen readers the same. */}
        <span aria-hidden className="nums min-h-4 text-fg">
          {readout}
        </span>
        <div data-slot="activity-heatmap-legend" className="ml-auto flex items-center gap-1">
          <span className="mr-1">{labels.less}</span>
          {legendLevels.map(({ step, name }) => (
            <button
              key={step}
              type="button"
              aria-pressed={level === step}
              aria-label={name}
              title={name}
              onClick={() => setLevel(level === step ? null : step)}
              onPointerEnter={() => setLevel(step)}
              onPointerLeave={() => setLevel(null)}
              className="focus-ring size-3 rounded-[2px]"
              style={{ background: fill(step) }}
            />
          ))}
          <span className="ml-1">{labels.more}</span>
        </div>
      </div>

      {/* Hidden in a box: a table is never narrower than its rows, so hidden on its own it would widen the page. */}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th>{labels.month}</th>
              <th>{labels.total("").trim()}</th>
              <th>{labels.busiest}</th>
            </tr>
          </thead>
          <tbody>
            {[...monthRows.entries()].map(([key, row]) => (
              <tr key={key}>
                <th>{longMonth.format(asDate(`${key}-01`))}</th>
                <td>{counted(row.total)}</td>
                <td>{row.best ? describe(row.best) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
