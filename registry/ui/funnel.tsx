"use client";

import { ArrowDownIcon, ArrowDownRightIcon, ArrowUpRightIcon } from "@phosphor-icons/react/ssr";
import { type ComponentProps, type CSSProperties, type KeyboardEvent, type ReactNode, useState } from "react";
import { useArrive } from "@/registry/lib/arrive";
import { cn } from "@/registry/lib/cn";
import { Figure } from "@/registry/lib/figure";
import { useTween } from "@/registry/lib/tween";
import { Skeleton, SkeletonText } from "@/registry/ui/skeleton";

export type FunnelStep = {
  /** The step, like "Added to cart". */
  label: string;
  /** How many reached it. With `parts`, the parts add up to it. */
  value: number;
  /** How many of each part reached it, by part `key`, like `{ mobile: 9800, desktop: 6600 }`. */
  parts?: Record<string, number>;
  /** How many reached it in the period before. Each step's conversion then shows how it moved, in points. */
  previous?: number;
  /** A line of your own under the step, like "median 2d 4h to convert". Also in the tooltip. */
  detail?: ReactNode;
};

/** A slice of every step, like a device or a plan, drawn as its own band through the funnel. */
export type FunnelPart = {
  key: string;
  label: string;
  /** A CSS colour. Defaults to the chart slot for its place in `parts`. */
  color?: string;
};

/** Options for `Intl.NumberFormat`, or your own function. */
export type FunnelFormat = Intl.NumberFormatOptions | ((value: number) => string);

export type FunnelLabels = {
  noData: string;
  /** Under the first step's count. */
  start: string;
  /** Under the other steps' counts. */
  ofStart: (percent: string) => string;
  ofPrevious: (percent: string) => string;
  /** How many stopped before a step. */
  dropped: (count: string) => string;
  /** Marks the step where the largest share was lost. */
  biggestDrop: string;
  /** A change in conversion, in percentage points, like "0.4 pt". */
  points: (value: string) => string;
  up: string;
  down: string;
  /** Before the period-before conversion in the tooltip. */
  before: string;
};

const defaultLabels: FunnelLabels = {
  noData: "No data",
  start: "Start",
  ofStart: (percent) => `${percent} of start`,
  ofPrevious: (percent) => `${percent} of previous`,
  dropped: (count) => `${count} dropped`,
  biggestDrop: "Biggest drop",
  points: (value) => `${value} pt`,
  up: "Up",
  down: "Down",
  before: "Before",
};

const PLATEAU = 0.62; // of each step's length that is flat, at its true thickness; the rest eases into the next
const THICKNESS = 200; // the funnel's thickness at the start, in pixels
const STEP_LENGTH = 64; // each step's length in pixels when the funnel runs top to bottom

export type FunnelProps = Omit<ComponentProps<"figure">, "children"> & {
  /** Names the funnel for screen readers, like "Checkout funnel". */
  label: string;
  /** The steps, in order, from the widest. */
  steps: FunnelStep[];
  /** Splits every step into bands, like devices or plans. Each step then needs `parts`. */
  parts?: FunnelPart[];
  /** How counts read. Defaults to compact, like 61.2K. */
  format?: FunnelFormat;
  /** Passed to `Intl.NumberFormat`. Defaults to en-US. */
  locale?: string;
  /** The fill without `parts`. Defaults to the first chart colour. */
  color?: string;
  /** What each step's share is of: the first step, or the one before. Defaults to first. */
  basis?: "first" | "previous";
  /** `horizontal` flows left to right with a heading over each step; `vertical` runs top to bottom. `auto` picks vertical when narrow. Defaults to auto. */
  orientation?: "auto" | "horizontal" | "vertical";
  /** The step being read, by its label, when you control it, so a table or a chart beside it can follow. */
  active?: string | null;
  /** Called as the step being read changes, with its label, or null when it is let go. */
  onActiveChange?: (active: string | null) => void;
  /** Called with a step's label when it is clicked or chosen with Enter, like to list who dropped off there. */
  onPick?: (step: string) => void;
  /** Slides the counts' changed digits when new numbers arrive. Defaults to true. */
  animate?: boolean;
  /** Holds the funnel's place while the steps load. */
  loading?: boolean;
  /** Replaces the funnel's words, for other languages. */
  labels?: Partial<FunnelLabels>;
};

type Edge = { a: number; b: number }; // a band's two edges at one step, as fractions of the thickness

// One band's outline: flat for each step's plateau, eased into the next with a smooth curve.
function outline(edges: Edge[], vertical: boolean) {
  const n = edges.length;
  const point = (along: number, across: number) => (vertical ? `${across} ${along}` : `${along} ${across}`);
  const flatEnd = (i: number) => (i === n - 1 ? 100 : ((i + PLATEAU) / n) * 100);
  const end = (i: number) => ((i + 1) / n) * 100;
  // Forward along one edge, then back along the other.
  let d = "";
  edges.forEach((edge, i) => {
    d += `${i ? "L" : "M"}${point((i / n) * 100, edge.a * 100)}L${point(flatEnd(i), edge.a * 100)}`;
    if (i < n - 1) {
      const mid = (flatEnd(i) + end(i)) / 2;
      const next = edges[i + 1].a * 100;
      d += `C${point(mid, edge.a * 100)} ${point(mid, next)} ${point(end(i), next)}`;
    }
  });
  for (let i = n - 1; i >= 0; i--) {
    const here = edges[i].b * 100;
    if (i < n - 1) {
      const mid = (flatEnd(i) + end(i)) / 2;
      const next = edges[i + 1].b * 100;
      d += `L${point(end(i), next)}C${point(mid, next)} ${point(mid, here)} ${point(flatEnd(i), here)}`;
    } else {
      d += `L${point(100, here)}`;
    }
    d += `L${point((i / n) * 100, here)}`;
  }
  return `${d}Z`;
}

/**
 * How many make it through each step, drawn as one shape that narrows like a funnel. Each step is
 * flat at its true thickness and eases into the next, with its count and share beside it and the
 * drop between steps. `parts` splits it into bands, like mobile and desktop.
 */
export function Funnel({
  label,
  parts,
  format = { notation: "compact", maximumFractionDigits: 1 },
  locale = "en-US",
  color = "var(--qui-chart-1)",
  basis = "first",
  orientation = "auto",
  active: controlled,
  onActiveChange,
  onPick,
  animate = true,
  loading = false,
  labels: customLabels,
  className,
  steps: given,
  ...props
}: FunnelProps) {
  const labels = { ...defaultLabels, ...customLabels };
  const [own, setOwn] = useState<string | null>(null);
  // One part shown alone, chosen from the legend; its own counts make the funnel.
  const [only, setOnly] = useState<string | null>(null);
  const text = (value: number) =>
    typeof format === "function" ? format(value) : new Intl.NumberFormat(locale, format).format(value);
  const full = (value: number) => new Intl.NumberFormat(locale).format(value);
  const percent = (value: number) =>
    new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: value < 0.1 ? 1 : 0,
    }).format(value);

  const alone = only && parts?.some((part) => part.key === only) ? only : null;
  const steps: FunnelStep[] = alone
    ? given.map((step) => ({ label: step.label, value: step.parts?.[alone] ?? 0, detail: step.detail }))
    : given;
  const shownParts = alone ? undefined : parts;
  const activeLabel = controlled !== undefined ? controlled : own;
  const found = activeLabel === null ? -1 : steps.findIndex((step) => step.label === activeLabel);
  const active = found < 0 ? null : found;
  const setActive = (next: number | null) => {
    const name = next === null ? null : (steps[next]?.label ?? null);
    setOwn(name);
    onActiveChange?.(name);
  };

  // The shape draws from counts that glide to new numbers; the words read the counts themselves.
  // With parts, the shape is always drawn part by part: showing one alone glides the others to
  // nothing while it grows to fill the funnel, rather than swapping one shape for another.
  const partOn = (key: string) => !alone || key === alone;
  const glided = useTween(
    [
      ...given.map((step) =>
        parts?.length
          ? parts.reduce((sum, part) => sum + (partOn(part.key) ? (step.parts?.[part.key] ?? 0) : 0), 0)
          : step.value,
      ),
      ...given.flatMap((step) => (parts ?? []).map((part) => (partOn(part.key) ? (step.parts?.[part.key] ?? 0) : 0))),
    ],
    animate,
  );
  const { ref: arriveRef, arriving } = useArrive<HTMLElement>(animate);

  if (loading || !steps.length) {
    return (
      <figure
        data-slot="funnel"
        aria-label={label}
        aria-busy={loading || undefined}
        className={cn("flex flex-col gap-4", className)}
        {...props}
      >
        {loading ? (
          <>
            <SkeletonText className="w-1/2" />
            <Skeleton className="rounded-[4px]" style={{ height: THICKNESS }} />
          </>
        ) : (
          <div className="grid min-h-24 place-items-center text-(length:--qui-text) text-fg-subtle">
            {labels.noData}
          </div>
        )}
      </figure>
    );
  }

  const n = steps.length;
  const first = steps[0].value || 1;
  const share = (i: number) => {
    const base = basis === "first" ? first : steps[i - 1]?.value || steps[i].value;
    return base ? steps[i].value / base : 0;
  };
  // The same share in the period before, so each step can say how its conversion moved.
  const compared = steps.every((step) => step.previous !== undefined) && (steps[0].previous ?? 0) > 0;
  const shareBefore = (i: number) => {
    const base = basis === "first" ? steps[0].previous : steps[i - 1]?.previous;
    return base ? (steps[i].previous ?? 0) / base : 0;
  };
  const moved = (i: number) => (compared && i > 0 ? (share(i) - shareBefore(i)) * 100 : null);
  const pointsText = (value: number) =>
    labels.points(new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.abs(value)));
  const drops = steps.map((step, i) => (i && steps[i - 1].value ? 1 - step.value / steps[i - 1].value : -1));
  const biggest = n > 2 ? drops.indexOf(Math.max(...drops)) : -1;
  const drawn = given.map((step, i) => ({
    ...step,
    value: glided[i] ?? step.value,
    parts: parts
      ? Object.fromEntries(
          parts.map((part, k) => [part.key, glided[n + i * parts.length + k] ?? step.parts?.[part.key] ?? 0]),
        )
      : step.parts,
  }));
  const thickness = drawn.map((step) => Math.max(0, Math.min(1, step.value / (drawn[0].value || 1))));

  // One band for the whole, or one per part, stacked from the top edge down. A part on its way out
  // keeps its band until it has glided to nothing.
  const bands = parts?.length
    ? parts
        .map((part, k) => ({
          key: part.key,
          label: part.label,
          color: part.color ?? `var(--qui-chart-${(k % 8) + 1})`,
          edges: drawn.map((step, i) => {
            const top = (1 - thickness[i]) / 2;
            const before = parts.slice(0, k).reduce((sum, p) => sum + (step.parts?.[p.key] ?? 0), 0);
            const mine = step.parts?.[part.key] ?? 0;
            const scale = step.value ? thickness[i] / step.value : 0;
            return { a: top + before * scale, b: top + (before + mine) * scale };
          }),
        }))
        .filter((band) => band.edges.some((edge) => edge.b - edge.a > 0.002))
    : [
        {
          key: "all",
          label,
          color,
          edges: thickness.map((t) => ({ a: (1 - t) / 2, b: (1 + t) / 2 })),
        },
      ];
  // The period before's shape, as an outline behind: each step's thickness as its share of its own start.
  const ghost = compared
    ? steps.map((step) => {
        const t = Math.max(0, Math.min(1, (step.previous ?? 0) / (steps[0].previous || 1)));
        return { a: (1 - t) / 2, b: (1 + t) / 2 };
      })
    : null;

  const shareText = (i: number) =>
    i === 0
      ? labels.start
      : basis === "first"
        ? labels.ofStart(percent(share(i)))
        : labels.ofPrevious(percent(share(i)));

  const describe = (i: number) => {
    const step = steps[i];
    const bits = [`${step.label}: ${full(step.value)}`];
    if (i > 0) {
      bits.push(shareText(i));
      bits.push(labels.dropped(full(Math.max(0, steps[i - 1].value - step.value))));
    }
    const change = moved(i);
    if (change !== null && Math.abs(change) >= 0.05)
      bits.push(`${change > 0 ? labels.up : labels.down} ${pointsText(change)}`);
    for (const part of shownParts ?? []) bits.push(`${part.label} ${full(step.parts?.[part.key] ?? 0)}`);
    if (i === biggest) bits.push(labels.biggestDrop);
    return bits.join(", ");
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const from = active ?? 0;
    const to = {
      ArrowLeft: from - 1,
      ArrowUp: from - 1,
      ArrowRight: from + 1,
      ArrowDown: from + 1,
      Home: 0,
      End: n - 1,
    }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      setActive(Math.min(n - 1, Math.max(0, to)));
    } else if (event.key === "Enter" && active !== null) {
      onPick?.(steps[active].label);
    } else if (event.key === "Escape") {
      setActive(null);
    }
  };

  // A step's change in conversion since the period before, as an arrow and points.
  const movement = (i: number) => {
    const change = moved(i);
    if (change === null || Math.abs(change) < 0.05) return null;
    return (
      <span
        data-slot="funnel-change"
        className={cn(
          "nums inline-flex items-center gap-0.5 [&_svg]:size-3",
          change > 0 ? "text-success" : "text-danger",
        )}
      >
        {change > 0 ? <ArrowUpRightIcon weight="bold" /> : <ArrowDownRightIcon weight="bold" />}
        <span className="sr-only">{change > 0 ? labels.up : labels.down}</span>
        {pointsText(change)}
      </span>
    );
  };
  const count = (value: number) => <Figure value={value} text={text(value)} animate={animate} />;

  const shape = (vertical: boolean) => (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      // Arrives a touch smaller and grows into place.
      className="motion-arrive absolute inset-0 size-full overflow-visible"
      style={{ "--arrive-scale": 0.97, "--arrive-from": "0 0" } as CSSProperties}
    >
      {bands.map((band) => (
        <path key={band.key} d={outline(band.edges, vertical)} fill={band.color} fillOpacity={0.85} />
      ))}
      {ghost && (
        <path
          data-slot="funnel-previous"
          d={outline(ghost, vertical)}
          fill="none"
          stroke="var(--qui-fg-muted)"
          strokeWidth={1.25}
          strokeDasharray="4 3"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {/* A hairline of the surface between bands, never an outline around them. */}
      {bands.slice(1).map((band) => (
        <path
          key={band.key}
          d={outline(
            band.edges.map((edge) => ({ a: edge.a, b: edge.a })),
            vertical,
          )}
          fill="none"
          stroke="var(--qui-surface)"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );

  // Steps other than the one being read step back, so it stands out.
  const veil = (vertical: boolean) =>
    active !== null &&
    steps.map((step, i) =>
      i === active ? null : (
        <span
          key={step.label}
          aria-hidden
          className="motion-lift pointer-events-none absolute bg-surface/45"
          style={
            vertical
              ? {
                  left: 0,
                  right: 0,
                  top: `${(i / n) * 100}%`,
                  height: `${100 / n}%`,
                }
              : {
                  top: 0,
                  bottom: 0,
                  left: `${(i / n) * 100}%`,
                  width: `${100 / n}%`,
                }
          }
        />
      ),
    );

  // Choosing a part shows its funnel alone, with its own rates; choosing it again brings the rest back.
  const legend = parts?.length ? (
    <div
      data-slot="funnel-legend"
      className="flex flex-wrap gap-x-4 gap-y-1 text-[calc(var(--qui-text)-0.0625rem)] text-fg-muted"
    >
      {parts.map((part, k) => {
        const on = alone === part.key;
        const dimmed = alone !== null && !on;
        return (
          <button
            key={part.key}
            type="button"
            aria-pressed={on}
            onClick={() => setOnly(on ? null : part.key)}
            className={cn(
              "focus-ring motion-control flex items-center gap-1.5 rounded-sm hover:text-fg",
              on && "text-fg",
              dimmed && "text-fg-subtle",
            )}
          >
            <span
              aria-hidden
              className="size-2.5 rounded-[2px]"
              style={{
                background: dimmed ? "var(--qui-border-strong)" : (part.color ?? `var(--qui-chart-${(k % 8) + 1})`),
              }}
            />
            {part.label}
          </button>
        );
      })}
    </div>
  ) : null;

  const plotProps = {
    "data-slot": "funnel-plot",
    role: "slider",
    tabIndex: 0,
    "aria-label": label,
    "aria-valuemin": 0,
    "aria-valuemax": n - 1,
    "aria-valuenow": active ?? 0,
    "aria-valuetext": describe(active ?? 0),
    onKeyDown,
    onBlur: () => setActive(null),
    onPointerLeave: () => setActive(null),
    onClick: () => {
      if (active !== null) onPick?.(steps[active].label);
    },
  } as const;

  const tooltip = active !== null && (
    <div
      data-slot="funnel-tooltip"
      className="motion-appear pointer-events-none flex min-w-44 flex-col gap-0.5 rounded-control border border-border bg-surface-raised px-3 py-2 text-xs whitespace-nowrap shadow-float"
    >
      <span className="text-fg-muted">{steps[active].label}</span>
      <span className="nums font-semibold text-fg">{full(steps[active].value)}</span>
      {active > 0 && (
        <span className="nums text-fg-muted">
          {shareText(active)} · {labels.dropped(full(Math.max(0, steps[active - 1].value - steps[active].value)))}
        </span>
      )}
      {active > 0 && compared && (
        <span className="nums flex items-center gap-2 text-fg-subtle">
          {labels.before} {percent(shareBefore(active))}
          {movement(active)}
        </span>
      )}
      {steps[active].detail && <span className="text-fg-muted">{steps[active].detail}</span>}
      {shownParts?.map((part) => (
        <span key={part.key} className="flex items-center gap-2">
          <span
            className="h-0.5 w-3 shrink-0 rounded-full"
            style={{ background: part.color ?? `var(--qui-chart-${((parts?.indexOf(part) ?? 0) % 8) + 1})` }}
          />
          <span className="nums font-medium text-fg">{full(steps[active].parts?.[part.key] ?? 0)}</span>
          <span className="text-fg-muted">{part.label}</span>
        </span>
      ))}
    </div>
  );

  const horizontal = (
    <div className={cn("flex-col gap-4", orientation === "auto" ? "hidden @xl/funnel:flex" : "flex")}>
      <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {steps.map((step, i) => (
          <div key={step.label} className="flex min-w-0 flex-col">
            <span className="text-[calc(var(--qui-text)-0.0625rem)] text-fg-muted">{step.label}</span>
            <span className="nums text-xl leading-7 font-semibold">{count(step.value)}</span>
            <span className="nums flex flex-wrap items-center gap-x-2 text-[calc(var(--qui-text)-0.0625rem)] text-fg-subtle">
              {shareText(i)}
              {movement(i)}
            </span>
            {step.detail && (
              <span className="truncate text-[calc(var(--qui-text)-0.0625rem)] text-fg-muted">{step.detail}</span>
            )}
          </div>
        ))}
      </div>
      <div
        {...plotProps}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setActive(Math.min(n - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * n))));
        }}
        className={cn("focus-ring relative rounded-sm", onPick && "cursor-pointer")}
        style={{ height: THICKNESS }}
      >
        {shape(false)}
        {veil(false)}
        {active !== null && (
          <div
            className="absolute top-0 z-10"
            style={
              active < n / 2
                ? { left: `calc(${((active + 1) / n) * 100}% + 8px)` }
                : { right: `calc(${((n - active) / n) * 100}% + 8px)` }
            }
          >
            {tooltip}
          </div>
        )}
      </div>
      <div className="relative h-5 text-xs text-fg-muted">
        {steps.slice(1).map((step, k) => {
          const i = k + 1;
          return (
            <span
              key={step.label}
              className={cn(
                "nums absolute flex -translate-x-1/2 items-center gap-1 whitespace-nowrap [&_svg]:size-3",
                i === biggest && "font-medium text-fg",
              )}
              style={{ left: `${(i / n) * 100}%` }}
            >
              <ArrowDownIcon aria-hidden weight="bold" />
              {percent(Math.max(0, drops[i]))}
              {i === biggest && <span className="sr-only">, {labels.biggestDrop}</span>}
            </span>
          );
        })}
      </div>
      {legend}
    </div>
  );

  const vertical = (
    <div className={cn("flex-col gap-4", orientation === "auto" ? "flex @xl/funnel:hidden" : "flex")}>
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] @md/funnel:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)] gap-x-3">
        <div className="flex flex-col">
          {steps.map((step) => (
            <div key={step.label} className="flex min-w-0 flex-col justify-center" style={{ height: STEP_LENGTH }}>
              <span className="line-clamp-2 text-(length:--qui-text) leading-tight font-medium">{step.label}</span>
              {step.detail && <span className="truncate text-xs text-fg-muted">{step.detail}</span>}
            </div>
          ))}
        </div>
        <div
          {...plotProps}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setActive(Math.min(n - 1, Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * n))));
          }}
          className={cn("focus-ring relative rounded-sm", onPick && "cursor-pointer")}
          style={{ height: STEP_LENGTH * n }}
        >
          {shape(true)}
          {veil(true)}
        </div>
        <div className="flex flex-col">
          {steps.map((step, i) => (
            <div
              key={step.label}
              className="flex flex-col items-end justify-center text-right"
              style={{ height: STEP_LENGTH }}
            >
              <span className="nums text-(length:--qui-text) font-semibold">{count(step.value)}</span>
              <span className={cn("nums text-xs text-fg-subtle", i === biggest && "text-fg")}>
                {i === 0 ? labels.start : `${percent(share(i))} · ↓ ${percent(Math.max(0, drops[i]))}`}
              </span>
              {movement(i) && <span className="text-xs">{movement(i)}</span>}
            </div>
          ))}
        </div>
      </div>
      {active !== null && <div className="self-center">{tooltip}</div>}
      {legend}
    </div>
  );

  return (
    <figure
      ref={arriveRef}
      data-slot="funnel"
      data-arriving={arriving || undefined}
      aria-label={label}
      className={cn("@container/funnel flex flex-col", className)}
      {...props}
    >
      {orientation !== "vertical" && horizontal}
      {orientation !== "horizontal" && vertical}
      {/* Every number as an ordered list, for screen readers. */}
      <ol className="sr-only">
        {steps.map((step, i) => (
          <li key={step.label}>{describe(i)}</li>
        ))}
      </ol>
    </figure>
  );
}
