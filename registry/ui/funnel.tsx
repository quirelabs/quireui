"use client";

import { ArrowDownIcon } from "@phosphor-icons/react/ssr";
import { type ComponentProps, type KeyboardEvent, useState } from "react";
import { cn } from "@/registry/lib/cn";
import { Skeleton, SkeletonText } from "@/registry/ui/skeleton";

export type FunnelStep = {
  /** The step, like "Added to cart". */
  label: string;
  /** How many reached it. With `parts`, the parts add up to it. */
  value: number;
  /** How many of each part reached it, by part `key`, like `{ mobile: 9800, desktop: 6600 }`. */
  parts?: Record<string, number>;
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
};

const defaultLabels: FunnelLabels = {
  noData: "No data",
  start: "Start",
  ofStart: (percent) => `${percent} of start`,
  ofPrevious: (percent) => `${percent} of previous`,
  dropped: (count) => `${count} dropped`,
  biggestDrop: "Biggest drop",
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
  steps,
  parts,
  format = { notation: "compact", maximumFractionDigits: 1 },
  locale = "en-US",
  color = "var(--qui-chart-1)",
  basis = "first",
  orientation = "auto",
  loading = false,
  labels: customLabels,
  className,
  ...props
}: FunnelProps) {
  const labels = { ...defaultLabels, ...customLabels };
  const [active, setActive] = useState<number | null>(null);
  const text = (value: number) =>
    typeof format === "function" ? format(value) : new Intl.NumberFormat(locale, format).format(value);
  const full = (value: number) => new Intl.NumberFormat(locale).format(value);
  const percent = (value: number) =>
    new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: value < 0.1 ? 1 : 0,
    }).format(value);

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
  const drops = steps.map((step, i) => (i && steps[i - 1].value ? 1 - step.value / steps[i - 1].value : -1));
  const biggest = n > 2 ? drops.indexOf(Math.max(...drops)) : -1;
  const thickness = steps.map((step) => Math.max(0, Math.min(1, step.value / first)));

  // One band for the whole, or one per part, stacked from the top edge down.
  const bands = parts?.length
    ? parts.map((part, k) => ({
        key: part.key,
        label: part.label,
        color: part.color ?? `var(--qui-chart-${(k % 8) + 1})`,
        edges: steps.map((step, i) => {
          const top = (1 - thickness[i]) / 2;
          const before = parts.slice(0, k).reduce((sum, p) => sum + (step.parts?.[p.key] ?? 0), 0);
          const mine = step.parts?.[part.key] ?? 0;
          const scale = step.value ? thickness[i] / step.value : 0;
          return { a: top + before * scale, b: top + (before + mine) * scale };
        }),
      }))
    : [
        {
          key: "all",
          label,
          color,
          edges: thickness.map((t) => ({ a: (1 - t) / 2, b: (1 + t) / 2 })),
        },
      ];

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
    for (const part of parts ?? []) bits.push(`${part.label} ${full(step.parts?.[part.key] ?? 0)}`);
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
    } else if (event.key === "Escape") {
      setActive(null);
    }
  };

  const shape = (vertical: boolean) => (
    <svg
      aria-hidden
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="absolute inset-0 size-full overflow-visible"
    >
      {bands.map((band) => (
        <path key={band.key} d={outline(band.edges, vertical)} fill={band.color} fillOpacity={0.85} />
      ))}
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
          className="pointer-events-none absolute bg-surface/45"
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

  const legend = parts?.length ? (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[calc(var(--qui-text)-0.0625rem)] text-fg-muted">
      {bands.map((band) => (
        <span key={band.key} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-[2px]" style={{ background: band.color }} />
          {band.label}
        </span>
      ))}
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
  } as const;

  const tooltip = active !== null && (
    <div
      data-slot="funnel-tooltip"
      className="pointer-events-none flex min-w-44 flex-col gap-0.5 rounded-control border border-border bg-surface-raised px-3 py-2 text-xs whitespace-nowrap shadow-float"
    >
      <span className="text-fg-muted">{steps[active].label}</span>
      <span className="nums font-semibold text-fg">{full(steps[active].value)}</span>
      {active > 0 && (
        <span className="nums text-fg-muted">
          {labels.dropped(full(Math.max(0, steps[active - 1].value - steps[active].value)))}
        </span>
      )}
      {parts?.map((part, k) => (
        <span key={part.key} className="flex items-center gap-2">
          <span className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: bands[k].color }} />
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
          <div key={step.label} className="flex min-w-0 flex-col justify-end">
            <span className="text-[calc(var(--qui-text)-0.0625rem)] text-fg-muted">{step.label}</span>
            <span className="nums text-xl leading-7 font-semibold">{text(step.value)}</span>
            <span className="nums text-[calc(var(--qui-text)-0.0625rem)] text-fg-subtle">{shareText(i)}</span>
          </div>
        ))}
      </div>
      <div
        {...plotProps}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setActive(Math.min(n - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * n))));
        }}
        className="focus-ring relative rounded-sm"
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
            <div key={step.label} className="flex flex-col justify-center" style={{ height: STEP_LENGTH }}>
              <span className="line-clamp-2 text-(length:--qui-text) leading-tight font-medium">{step.label}</span>
            </div>
          ))}
        </div>
        <div
          {...plotProps}
          onPointerMove={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            setActive(Math.min(n - 1, Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * n))));
          }}
          className="focus-ring relative rounded-sm"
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
              <span className="nums text-(length:--qui-text) font-semibold">{text(step.value)}</span>
              <span className={cn("nums text-xs text-fg-subtle", i === biggest && "text-fg")}>
                {i === 0 ? labels.start : `${percent(share(i))} · ↓ ${percent(Math.max(0, drops[i]))}`}
              </span>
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
      data-slot="funnel"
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
