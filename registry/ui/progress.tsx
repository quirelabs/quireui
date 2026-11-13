"use client";

import { Meter as BaseMeter } from "@base-ui/react/meter";
import { Progress as BaseProgress } from "@base-ui/react/progress";
import { ArrowDownRightIcon, ArrowUpRightIcon, CheckIcon } from "@phosphor-icons/react/ssr";
import { type ComponentProps, type CSSProperties, type ReactNode, useState } from "react";
import { useArrive } from "@/registry/lib/arrive";
import { cn } from "@/registry/lib/cn";
import { Figure } from "@/registry/lib/figure";
import { useTween } from "@/registry/lib/tween";

type Tone = "neutral" | "muted" | "success" | "warning" | "danger" | "info";
const fills: Record<Tone, string> = {
  neutral: "bg-primary",
  // For minor parts of a stack, like "Other".
  muted: "bg-fg-subtle/60",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
};
const tracks = { sm: "h-1", md: "h-1.5", lg: "h-2" } as const;
type Size = keyof typeof tracks;

const stepTrack = "relative flex-1 overflow-hidden rounded-full bg-surface-active";
const percentOf = (value: number, max: number) => Math.min(1, Math.max(0, value / max));

// The fill sits in the track at full width and slides into view, so it never animates width.
function Fill({ fraction, tone, className }: { fraction: number; tone: Tone; className?: string }) {
  return (
    <span
      style={{ "--p": fraction } as CSSProperties}
      className={cn(
        "motion-fill absolute inset-0 translate-x-[calc((var(--p)-1)*100%)] rounded-full",
        fills[tone],
        className,
      )}
    />
  );
}

function Header({ label, value }: { label?: ReactNode; value?: ReactNode }) {
  if (!label && !value) return null;
  return (
    <div className="flex items-baseline justify-between gap-3 text-body">
      {label}
      <span className="nums text-fg-muted">{value}</span>
    </div>
  );
}

export type ProgressProps = Omit<ComponentProps<typeof BaseProgress.Root>, "value" | "children"> & {
  /** How far along. `null` means the amount is unknown, and the bar sweeps instead. */
  value: number | null;
  /** The value that means done. Defaults to 100. */
  max?: number;
  /** What is in progress, shown above the bar on the left. */
  label?: ReactNode;
  /** The text on the right, e.g. "5 of 12". Defaults to the percentage. */
  valueLabel?: ReactNode;
  /** Splits the bar into this many segments, for steps like "2 of 4". */
  steps?: number;
  /** The bar's thickness: 4, 6 or 8px. Defaults to md. */
  size?: Size;
  /** The fill colour while in progress; it turns green when done. Defaults to neutral. */
  tone?: Tone;
};

/** Work moving toward done: an upload, an import, onboarding steps. */
export function Progress({
  value,
  max = 100,
  label,
  valueLabel,
  steps,
  size = "md",
  tone = "neutral",
  className,
  ...props
}: ProgressProps) {
  const fraction = value === null ? 0 : percentOf(value, max);
  const done = value !== null && fraction >= 1;
  // Finishing turns the bar green and stamps a check in place of the number.
  const shownTone = done ? "success" : tone;
  const right =
    value === null ? (
      valueLabel
    ) : done ? (
      <span key="done" className="motion-stamp inline-flex items-center gap-1 text-success [&_svg]:size-3.5">
        <CheckIcon weight="bold" />
        Done
      </span>
    ) : (
      (valueLabel ?? `${Math.round(fraction * 100)}%`)
    );

  return (
    <BaseProgress.Root
      data-slot="progress"
      value={value}
      max={max}
      // Screen readers hear what the screen shows, like "5 of 12" or "Done", not just a percentage.
      aria-valuetext={done ? "Done" : typeof valueLabel === "string" ? valueLabel : undefined}
      className={cn("flex w-full flex-col gap-2", className)}
      {...props}
    >
      <Header label={label && <BaseProgress.Label className="font-medium">{label}</BaseProgress.Label>} value={right} />
      {steps ? (
        <BaseProgress.Track className="flex gap-1">
          {Array.from({ length: steps }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: steps are positions
            <span key={i} className={cn(stepTrack, tracks[size])}>
              <Fill fraction={Math.min(1, Math.max(0, fraction * steps - i))} tone={shownTone} />
            </span>
          ))}
        </BaseProgress.Track>
      ) : (
        <BaseProgress.Track className={cn("relative overflow-hidden rounded-full bg-surface-active", tracks[size])}>
          {value === null ? (
            <span data-sweep className={cn("motion-fill absolute inset-y-0 left-0 w-2/5 rounded-full", fills[tone])} />
          ) : (
            <Fill fraction={fraction} tone={shownTone} />
          )}
        </BaseProgress.Track>
      )}
    </BaseProgress.Root>
  );
}

export type MeterLabels = {
  /** The state past `thresholds.warning`. */
  warning: string;
  /** The state past `thresholds.danger`. */
  danger: string;
  /** How far there is still to go, given it already written out, like "1.8 GB". */
  toGoal: (amount: string) => string;
  goalReached: string;
  /** A change in points of the range, like "6 pt". */
  points: (value: string) => string;
  up: string;
  down: string;
  /** After a change, what it is against. */
  vsBefore: string;
};

const defaultMeterLabels: MeterLabels = {
  warning: "Near limit",
  danger: "At limit",
  toGoal: (amount) => `${amount} to goal`,
  goalReached: "Goal reached",
  points: (value) => `${value} pt`,
  up: "Up",
  down: "Down",
  vsBefore: "vs before",
};

/** A ring's width and height in pixels, by size. */
const rings = { sm: 56, md: 80, lg: 112 } as const;
const STROKE = 10; // the ring's thickness, in its 0 to 100 drawing units
const RADIUS = 50 - STROKE / 2;
const ROUND = 2 * Math.PI * RADIUS;
const strokes: Record<Tone, string> = {
  neutral: "stroke-primary",
  muted: "stroke-fg-subtle/60",
  success: "stroke-success",
  warning: "stroke-warning",
  danger: "stroke-danger",
  info: "stroke-info",
};

// Where a fraction of the way along a ring falls, from the top for a ring and from the lower left for a gauge.
const sweepOf = (shape: "ring" | "gauge") => (shape === "gauge" ? 0.75 : 1);
const startOf = (shape: "ring" | "gauge") => (shape === "gauge" ? 135 : -90);

/** A short mark across the ring at a fraction of the way round, for a goal or the period before. */
function RingTick({ shape, at, className }: { shape: "ring" | "gauge"; at: number; className: string }) {
  const angle = ((startOf(shape) + sweepOf(shape) * 360 * Math.min(1, Math.max(0, at))) * Math.PI) / 180;
  const inner = RADIUS - STROKE / 2 - 3;
  const outer = RADIUS + STROKE / 2 + 3;
  return (
    <line
      x1={50 + inner * Math.cos(angle)}
      y1={50 + inner * Math.sin(angle)}
      x2={50 + outer * Math.cos(angle)}
      y2={50 + outer * Math.sin(angle)}
      strokeWidth={2.5}
      strokeLinecap="round"
      className={className}
    />
  );
}

/** One arc of the ring, from a fraction of the way round to another. */
function RingArc({
  shape,
  from,
  to,
  className,
  rounded = false,
}: {
  shape: "ring" | "gauge";
  from: number;
  to: number;
  className: string;
  rounded?: boolean;
}) {
  const length = Math.max(0, to - from) * sweepOf(shape) * ROUND;
  if (length <= 0) return null;
  return (
    <circle
      cx={50}
      cy={50}
      r={RADIUS}
      fill="none"
      strokeWidth={STROKE}
      strokeLinecap={rounded ? "round" : "butt"}
      strokeDasharray={`${length} ${ROUND}`}
      strokeDashoffset={-from * sweepOf(shape) * ROUND}
      transform={`rotate(${startOf(shape)} 50 50)`}
      className={className}
    />
  );
}

/** The ring's track: a full circle, or three quarters for a gauge. */
function RingTrack({ shape }: { shape: "ring" | "gauge" }) {
  return <RingArc shape={shape} from={0} to={1} className="stroke-surface-active" />;
}

const pointsText = (value: number, labels: MeterLabels) =>
  labels.points(new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(Math.abs(value)));

export type MeterProps = Omit<ComponentProps<typeof BaseMeter.Root>, "children"> & {
  /** What is measured: above the bar on the left, or beside the ring. */
  label?: ReactNode;
  /** The value as it reads, e.g. "7.2 GB of 10 GB". Defaults to the percentage. */
  valueLabel?: ReactNode;
  /** `bar`, a full `ring`, or a three-quarter `gauge`. The same props work for all three. Defaults to bar. */
  shape?: "bar" | "ring" | "gauge";
  /** A bar's thickness, 4, 6 or 8px, or a ring's size, 56, 80 or 112px. Defaults to md. */
  size?: Size;
  /** Fixed colour. Without it the colour follows the thresholds. */
  tone?: Tone;
  /** Where it turns amber and red, as fractions, and says so in words. `false` keeps it neutral. Defaults to 0.8 and 0.95. */
  thresholds?: { warning: number; danger: number } | false;
  /** A target within the range: marked on the bar or ring, with how far there is to go. */
  goal?: number;
  /** The value in the period before: a faint mark where it was, and how far it moved, in points of the range. */
  previous?: number;
  /** How amounts read in "to goal", like `(v) => \`${v} GB\``. Defaults to points of the range. */
  format?: (value: number) => string;
  /** Replaces the meter's words, for other languages. */
  labels?: Partial<MeterLabels>;
};

/**
 * An amount within a range: storage, seats, plan usage. It warns as it fills up, in colour and in
 * words, as a bar, a ring or a gauge, with an optional goal and the period before.
 */
export function Meter({
  value,
  max = 100,
  label,
  valueLabel,
  shape = "bar",
  size = "md",
  tone,
  thresholds = { warning: 0.8, danger: 0.95 },
  goal,
  previous,
  format,
  labels: customLabels,
  className,
  ...props
}: MeterProps) {
  const labels = { ...defaultMeterLabels, ...customLabels };
  const fraction = percentOf(value, max);
  // A ring's fill glides to a new value (the bar's fill slides in CSS); it arrives once, in view.
  const [glide] = useTween([fraction]);
  const { ref: arriveRef, arriving } = useArrive<HTMLDivElement>(shape !== "bar");
  const state =
    thresholds && fraction >= thresholds.danger
      ? "danger"
      : thresholds && fraction >= thresholds.warning
        ? "warning"
        : null;
  const shownTone = tone ?? state ?? "neutral";
  const stateWord = state && !tone ? labels[state] : null;
  const shownValue = valueLabel ?? `${Math.round(fraction * 100)}%`;

  // How far to the goal, and how far it moved since the period before.
  const goalText =
    goal === undefined
      ? null
      : value >= goal
        ? labels.goalReached
        : labels.toGoal(format ? format(goal - value) : `${Math.round(((goal - value) / max) * 100)}%`);
  const change = previous === undefined ? null : (fraction - percentOf(previous, max)) * 100;
  const changeText =
    change === null || Math.abs(change) < 0.05 ? null : (
      <span className="nums inline-flex items-center gap-0.5 [&_svg]:size-3">
        {change > 0 ? <ArrowUpRightIcon weight="bold" /> : <ArrowDownRightIcon weight="bold" />}
        <span className="sr-only">{change > 0 ? labels.up : labels.down}</span>
        {pointsText(change, labels)} {labels.vsBefore}
      </span>
    );
  const spoken = [
    typeof valueLabel === "string" ? valueLabel : `${Math.round(fraction * 100)}%`,
    stateWord,
    goalText,
    change !== null && Math.abs(change) >= 0.05
      ? `${change > 0 ? labels.up : labels.down} ${pointsText(change, labels)} ${labels.vsBefore}`
      : null,
  ]
    .filter(Boolean)
    .join(", ");

  const notes =
    goalText || changeText ? (
      <div
        aria-hidden
        className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small text-fg-muted"
      >
        {goalText && <span>{goalText}</span>}
        {changeText}
      </div>
    ) : null;

  if (shape !== "bar") {
    const px = rings[size];
    return (
      <BaseMeter.Root
        data-slot="meter"
        data-shape={shape}
        ref={arriveRef}
        data-arriving={arriving || undefined}
        value={value}
        max={max}
        aria-valuetext={spoken}
        className={cn("flex items-center gap-3", className)}
        {...props}
      >
        <div className="relative shrink-0" style={{ width: px, height: px }}>
          <svg
            aria-hidden
            viewBox="-4 -4 108 108"
            className="motion-arrive size-full overflow-visible"
            style={{ "--arrive-scale": 0.96, "--arrive-from": "0 0" } as CSSProperties}
          >
            <RingTrack shape={shape} />
            <RingArc shape={shape} from={0} to={glide} rounded className={strokes[shownTone]} />
            {previous !== undefined && (
              <RingTick shape={shape} at={percentOf(previous, max)} className="stroke-fg-subtle" />
            )}
            {goal !== undefined && <RingTick shape={shape} at={percentOf(goal, max)} className="stroke-fg" />}
          </svg>
          <span
            aria-hidden
            className={cn(
              "nums pointer-events-none absolute inset-0 flex items-center justify-center font-semibold tracking-tight",
              size === "sm" ? "text-caption" : size === "md" ? "text-sm" : "text-lg",
              shape === "gauge" && "pt-1",
              state === "danger" && !tone && "text-danger",
            )}
          >
            {typeof value === "number" && valueLabel === undefined ? (
              <Figure value={Math.round(fraction * 100)} text={`${Math.round(fraction * 100)}%`} />
            ) : (
              shownValue
            )}
          </span>
        </div>
        {(label || stateWord || notes) && (
          <div className="flex min-w-0 flex-col gap-0.5">
            {label && <BaseMeter.Label className="font-medium">{label}</BaseMeter.Label>}
            {stateWord && (
              <span
                aria-hidden
                className={cn(
                  "text-small",
                  state === "danger" ? "text-danger" : "text-fg-muted",
                )}
              >
                {stateWord}
              </span>
            )}
            {notes}
          </div>
        )}
      </BaseMeter.Root>
    );
  }

  return (
    <BaseMeter.Root
      data-slot="meter"
      value={value}
      max={max}
      aria-valuetext={spoken}
      className={cn("flex w-full flex-col gap-2", className)}
      {...props}
    >
      <Header
        label={label && <BaseMeter.Label className="font-medium">{label}</BaseMeter.Label>}
        value={
          <span className={cn(state === "danger" && !tone && "text-danger")}>
            {stateWord && <span aria-hidden>{stateWord} · </span>}
            {shownValue}
          </span>
        }
      />
      {/* The marks sit outside the track's clip, so they reach past its edges and stay easy to see. */}
      <div className="relative">
        <BaseMeter.Track className={cn("relative overflow-hidden rounded-full bg-surface-active", tracks[size])}>
          <Fill fraction={fraction} tone={shownTone} />
        </BaseMeter.Track>
        {previous !== undefined && (
          <span
            aria-hidden
            data-slot="meter-previous"
            className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-fg-subtle"
            style={{ left: `${percentOf(previous, max) * 100}%` }}
          />
        )}
        {goal !== undefined && (
          <span
            aria-hidden
            data-slot="meter-goal"
            className="absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-fg"
            style={{ left: `${percentOf(goal, max) * 100}%` }}
          />
        )}
      </div>
      {notes}
    </BaseMeter.Root>
  );
}

export type MeterStackPart = { label: string; value: number; tone: Tone; valueLabel?: ReactNode };

/**
 * Several parts of one total in a single bar or ring, with a legend, like storage by type.
 * Hovering a part or its legend entry brings it forward and quiets the rest.
 */
export function MeterStack({
  parts,
  max,
  label,
  valueLabel,
  shape = "bar",
  size,
  className,
}: {
  /** The parts, in order, each with a label, a value and a tone. */
  parts: MeterStackPart[];
  /** The whole range the parts add up within, e.g. 10 for 10 GB. */
  max: number;
  /** What is measured, shown above the bar, or beside the ring. */
  label?: ReactNode;
  /** The text on the right, or in the ring, e.g. "7.2 GB of 10 GB". Defaults to the percentage used. */
  valueLabel?: ReactNode;
  /** `bar` or `ring`. Defaults to bar. */
  shape?: "bar" | "ring";
  /** A bar's thickness, 4, 6 or 8px, or a ring's size, 56, 80 or 112px. Defaults to lg for a bar, md for a ring. */
  size?: Size;
  className?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const total = parts.reduce((sum, part) => sum + part.value, 0);
  // The ring's parts glide to new sizes; it arrives once, in view.
  const glided = useTween(parts.map((part) => part.value));
  const { ref: arriveRef, arriving } = useArrive<HTMLDivElement>(shape === "ring");
  const shownValue = valueLabel ?? `${Math.round(percentOf(total, max) * 100)}%`;
  const legend = (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-small">
      {parts.map((part, i) => (
        <li
          key={part.label}
          onPointerEnter={() => setActive(i)}
          onPointerLeave={() => setActive(null)}
          className={cn("motion-fade flex items-center gap-1.5", active !== null && active !== i && "opacity-50")}
        >
          <span aria-hidden className={cn("size-2 rounded-full", fills[part.tone])} />
          <span>{part.label}</span>
          <span className="nums text-fg-muted">{part.valueLabel ?? part.value}</span>
        </li>
      ))}
    </ul>
  );

  if (shape === "ring") {
    const px = rings[size ?? "md"];
    // A gap of track between parts, as a share of the way round.
    const gap = parts.length > 1 ? 1.5 / ROUND : 0;
    const arcs: { from: number; to: number }[] = [];
    let start = 0;
    for (const [i, part] of parts.entries()) {
      const from = start;
      start += (glided[i] ?? part.value) / max;
      arcs.push({ from, to: Math.max(from, start - gap) });
    }
    return (
      <BaseMeter.Root
        data-slot="meter-stack"
        data-shape="ring"
        ref={arriveRef}
        data-arriving={arriving || undefined}
        value={total}
        max={max}
        aria-valuetext={typeof valueLabel === "string" ? valueLabel : undefined}
        className={cn("flex items-center gap-4", className)}
      >
        <div className="relative shrink-0" style={{ width: px, height: px }} onPointerLeave={() => setActive(null)}>
          <svg
            aria-hidden
            viewBox="-4 -4 108 108"
            className="motion-arrive size-full overflow-visible"
            style={{ "--arrive-scale": 0.96, "--arrive-from": "0 0" } as CSSProperties}
          >
            {/* The empty track reads the total again. */}
            <g onPointerEnter={() => setActive(null)}>
              <RingTrack shape="ring" />
            </g>
            {parts.map((part, i) => {
              return (
                // A hover preview for pointers; the legend and the value text carry the same.
                <g key={part.label} onPointerEnter={() => setActive(i)}>
                  <RingArc
                    shape="ring"
                    from={arcs[i].from}
                    to={arcs[i].to}
                    className={cn("motion-lift", strokes[part.tone], active !== null && active !== i && "opacity-35")}
                  />
                </g>
              );
            })}
          </svg>
          <span
            aria-hidden
            className={cn(
              "nums pointer-events-none absolute inset-0 flex items-center justify-center font-semibold tracking-tight",
              (size ?? "md") === "sm" ? "text-caption" : (size ?? "md") === "md" ? "text-sm" : "text-lg",
            )}
          >
            {active !== null ? (parts[active].valueLabel ?? parts[active].value) : shownValue}
          </span>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          {label && <BaseMeter.Label className="font-medium">{label}</BaseMeter.Label>}
          {legend}
        </div>
      </BaseMeter.Root>
    );
  }

  const starts: number[] = [];
  let offset = 0;
  for (const part of parts) {
    starts.push(offset);
    offset += part.value;
  }
  return (
    <BaseMeter.Root
      data-slot="meter-stack"
      value={total}
      max={max}
      aria-valuetext={typeof valueLabel === "string" ? valueLabel : undefined}
      className={cn("flex w-full flex-col gap-2", className)}
    >
      <Header label={label && <BaseMeter.Label className="font-medium">{label}</BaseMeter.Label>} value={shownValue} />
      <BaseMeter.Track
        className={cn("relative flex overflow-hidden rounded-full bg-surface-active", tracks[size ?? "lg"])}
        onPointerLeave={() => setActive(null)}
      >
        {parts.map((part, i) => {
          return (
            <span
              key={part.label}
              aria-hidden
              onPointerEnter={() => setActive(i)}
              style={{ left: `${(starts[i] / max) * 100}%`, width: `${(part.value / max) * 100}%` }}
              className={cn(
                // A hairline of track between parts keeps them apart.
                "motion-fade absolute inset-y-0 border-r-2 border-(--qui-surface) last:border-r-0",
                fills[part.tone],
                active !== null && active !== i && "opacity-35",
              )}
            />
          );
        })}
      </BaseMeter.Track>
      {legend}
    </BaseMeter.Root>
  );
}
