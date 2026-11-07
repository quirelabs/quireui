"use client";

import { ArrowDownRightIcon, ArrowUpRightIcon, MinusIcon } from "@phosphor-icons/react/ssr";
import { type ComponentProps, createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { cn } from "@/registry/lib/cn";
import type { Curve } from "@/registry/lib/curve";
import { Badge } from "@/registry/ui/badge";
import { Card, CardLink } from "@/registry/ui/card";
import { Meter } from "@/registry/ui/progress";
import { Skeleton, SkeletonText } from "@/registry/ui/skeleton";
import { Sparkline } from "@/registry/ui/sparkline";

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

const SETTLE = 300; // after a figure's digits have moved, it goes back to plain text
const FLAT = 0.05; // rounds to 0.0, so it reads as no change rather than an arrow beside a zero
const toText = (value: number, format: StatFormat | undefined, locale: string) =>
  typeof format === "function" ? format(value) : new Intl.NumberFormat(locale, format).format(value);

const GroupContext = createContext<{
  active: string | null;
  setActive: (label: string | null) => void;
} | null>(null);

/**
 * The figure, its digits sliding a few pixels as they change. Only digits that changed move, only
 * when new data arrives, and never while a point is being read. At rest it is plain text, so it
 * copies, finds and reads as one number.
 */
function Figure({ text, roll }: { text: string; roll?: "up" | "down" }) {
  const [shown, setShown] = useState(text);
  const [move, setMove] = useState<{ from: string; roll: "up" | "down" } | null>(null);
  if (shown !== text) {
    setShown(text);
    setMove(roll ? { from: shown, roll } : null);
  }
  useEffect(() => {
    if (!move) return;
    const done = setTimeout(() => setMove(null), SETTLE);
    return () => clearTimeout(done);
  }, [move]);
  if (!move) return text;
  const chars = [...text];
  const before = [...move.from];
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {chars.map((char, i) => {
          // Compared by place from the right, so $43,412 to $50,335 moves each digit that differs.
          const changed = /\d/.test(char) && before[before.length - (chars.length - i)] !== char;
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: one render of fixed characters, remade per move
              key={`${move.from}-${i}`}
              data-roll={changed ? move.roll : undefined}
              className={changed ? "motion-digit" : undefined}
            >
              {char}
            </span>
          );
        })}
      </span>
    </>
  );
}

export type StatCardProps = Omit<ComponentProps<typeof Card>, "children" | "color"> & {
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
  /** The same change as an amount, shown beside the percentage, like +4,210. Points read with `previous` get theirs worked out. */
  deltaValue?: number;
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
  /** How the sparkline runs between points. Defaults to linear. */
  curve?: Curve;
  /** The sparkline's colour: `neutral`, the default, `trend` to follow the change's tone, or any CSS colour. */
  chartColor?: "neutral" | "trend" | (string & {});
  /** Slides the digits that change when new data arrives. Defaults to true. */
  animate?: boolean;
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
  /** Anything under the figures, like a split by channel, sub-figures or a link to the report. */
  children?: ReactNode;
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
  deltaValue,
  lowerIsBetter = false,
  period,
  series,
  previous,
  chart = "line",
  curve = "linear",
  chartColor = "neutral",
  animate = true,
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
  children,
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
  // A point's amount comes from the period before; only shown when the card has one at rest.
  const before = point ? previous?.[index] : undefined;
  const shownAmount =
    deltaValue === undefined || deltaUnit !== "percent"
      ? undefined
      : point
        ? before === undefined || unfinished(index)
          ? undefined
          : point.value - before
        : deltaValue;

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

  // The figure rolls only when the value itself changes, never while a point is read or on arrival.
  const rest = useRef<number | null>(null);
  const roll =
    animate && !point && typeof value === "number" && rest.current !== null && value !== rest.current
      ? value > rest.current
        ? "up"
        : "down"
      : undefined;
  useEffect(() => {
    if (typeof value === "number") rest.current = value;
  }, [value]);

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
          <Figure text={text(shown)} roll={roll} />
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
          {figures && shownAmount !== undefined && Math.abs(shownAmount) > 0 && (
            <span data-slot="stat-card-amount" className="nums shrink-0 text-fg">
              {shownAmount > 0 ? "+" : "\u2212"}
              {text(Math.abs(shownAmount))}
            </span>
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
              label={labels.chart(label)}
              data={charted}
              type={chart}
              curve={curve}
              color={
                chartColor !== "trend"
                  ? chartColor
                  : delta === undefined || Math.abs(delta) < FLAT
                    ? "neutral"
                    : delta > 0 !== lowerIsBetter
                      ? "var(--qui-success)"
                      : "var(--qui-danger)"
              }
              previous={previous}
              partial={partial}
              active={active}
              onActiveChange={setActive}
              valueText={describe}
            />
          </div>
        ) : (
          // Same height as the line, so a card keeps its size between loading and loaded.
          <Skeleton className={cn("mt-2 h-12", !loading && "invisible")} />
        ))}

      {children && (
        // Above a card's link, so links and buttons inside it work on their own.
        <div data-slot="stat-card-footer" className="relative z-[1] mt-3">
          {children}
        </div>
      )}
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
