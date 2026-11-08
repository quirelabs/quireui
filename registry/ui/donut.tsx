"use client";

import { ArrowDownRightIcon, ArrowUpRightIcon } from "@phosphor-icons/react/ssr";
import { type ComponentProps, type CSSProperties, type KeyboardEvent, type ReactNode, useId, useState } from "react";
import { useArrive } from "@/registry/lib/arrive";
import { cn } from "@/registry/lib/cn";
import { Figure } from "@/registry/lib/figure";
import { useTween } from "@/registry/lib/tween";
import { Skeleton, SkeletonText } from "@/registry/ui/skeleton";

export type DonutItem = {
  /** The part's name, like "Mobile". Unique within the donut. */
  name: string;
  /** Its amount. Zero and negative amounts are left out. */
  value: number;
  /** Its amount in the period before, so its share can say how it moved. */
  previous?: number;
  /** A CSS colour. Defaults to the chart slot for its place in `items`. */
  color?: string;
};

/** Options for `Intl.NumberFormat`, or your own function. */
export type DonutFormat = Intl.NumberFormatOptions | ((value: number) => string);

/** What the donut reads at a part, or at rest, for drawing your own centre. */
export type DonutPoint = {
  /** The part being read, or null at rest. */
  name: string | null;
  value: number;
  /** Its share of the parts showing, from 0 to 1. */
  share: number;
  /** The total of the parts showing. */
  total: number;
};

export type DonutLabels = {
  noData: string;
  /** Under the total in the centre. */
  total: string;
  /** The part the smallest ones fold into. */
  other: string;
  /** A part's share in the middle, given it written out, like "42%". */
  ofTotal: (percent: string) => string;
  /** A change in share, in percentage points, like "3 pt". */
  points: (value: string) => string;
  up: string;
  down: string;
  /** The names of the parts in Other, for screen readers. */
  includes: (names: string) => string;
  /** After the first names of Other's parts, how many more there are, like "+2". */
  more: (count: number) => string;
  /** Said when a part is hidden or shown from the legend, with the new total. */
  hiddenNow: (name: string, total: string) => string;
  shownNow: (name: string, total: string) => string;
};

const defaultLabels: DonutLabels = {
  noData: "No data",
  total: "Total",
  other: "Other",
  ofTotal: (percent) => `${percent} of total`,
  points: (value) => `${value} pt`,
  up: "Up",
  down: "Down",
  includes: (names) => `includes ${names}`,
  more: (count) => `+${count}`,
  hiddenNow: (name, total) => `${name} hidden. Total ${total}`,
  shownNow: (name, total) => `${name} shown. Total ${total}`,
};

export type DonutProps = Omit<ComponentProps<"figure">, "children"> & {
  /** Names the donut for screen readers, like "Visitors by device". */
  label: string;
  /** The parts, in any order; they are drawn largest first, from the top, clockwise. */
  items: DonutItem[];
  /** How amounts read. */
  format?: DonutFormat;
  /** Passed to `Intl.NumberFormat`. Defaults to en-US. */
  locale?: string;
  /** Parts under this share of the whole fold into Other, when at least two would. Defaults to 0.03. */
  group?: number;
  /** The most slices drawn, Other included; the smallest past it fold into Other. Defaults to 6. */
  max?: number;
  /** The ring's width and height in pixels. Defaults to 200. */
  size?: number;
  /** The ring's thickness in pixels. Defaults to 28. */
  thickness?: number;
  /** The parts listed beside the ring, with their amounts and shares, which hide and show them. Defaults to true. */
  legend?: boolean;
  /** The parts hidden, by name, when you control them, so a filter elsewhere can drive them. Other is named by `labels.other`. */
  hidden?: string[];
  /** Called when the legend hides or shows a part, with the names now hidden. */
  onHiddenChange?: (hidden: string[]) => void;
  /** The part being read, by name, when you control it, so something beside the donut can follow. */
  active?: string | null;
  /** Called as the part being read changes, with its name, or null when it is let go. */
  onActiveChange?: (active: string | null) => void;
  /** Called with a part's name when its slice is clicked or chosen with Enter, like to filter the page by it. */
  onPick?: (name: string) => void;
  /** Your own centre, given what the donut reads. Defaults to the total, or the part being read. */
  center?: (point: DonutPoint) => ReactNode;
  /** Animates new numbers: slices glide to their new sizes and the total's changed digits slide. Defaults to true. */
  animate?: boolean;
  /** Holds the donut's place while the parts load. */
  loading?: boolean;
  /** Replaces the donut's words, for other languages. */
  labels?: Partial<DonutLabels>;
};

type Slice = {
  name: string;
  value: number;
  previous: number | null;
  color: string;
  /** The parts folded into Other. */
  members?: string[];
};

const GAP = 3; // pixels of surface between slices, at the ring's middle
const LIFT = 3; // pixels the slice being read moves out from the middle
const OTHER = "color-mix(in oklab, var(--qui-fg) 28%, var(--qui-surface))";

const polar = (center: number, radius: number, angle: number) =>
  `${Math.round((center + radius * Math.cos(angle)) * 1000) / 1000} ${Math.round((center + radius * Math.sin(angle)) * 1000) / 1000}`;

// One slice of the ring, between two angles measured clockwise from the top, its four corners rounded.
function arc(center: number, outer: number, inner: number, from: number, to: number, round = 0) {
  const a = from - Math.PI / 2;
  const b = to - Math.PI / 2;
  // A corner is never rounder than half the ring's thickness, or than the slice is wide.
  const r = Math.max(0, Math.min(round, (outer - inner) / 2, ((to - from) * inner) / 2.2));
  if (r < 0.5) {
    const large = to - from > Math.PI ? 1 : 0;
    return `M${polar(center, outer, a)}A${outer} ${outer} 0 ${large} 1 ${polar(center, outer, b)}L${polar(center, inner, b)}A${inner} ${inner} 0 ${large} 0 ${polar(center, inner, a)}Z`;
  }
  const o = r / outer;
  const i = r / inner;
  const largeOuter = b - o - (a + o) > Math.PI ? 1 : 0;
  const largeInner = b - i - (a + i) > Math.PI ? 1 : 0;
  return [
    `M${polar(center, outer - r, a)}`,
    `Q${polar(center, outer, a)} ${polar(center, outer, a + o)}`,
    `A${outer} ${outer} 0 ${largeOuter} 1 ${polar(center, outer, b - o)}`,
    `Q${polar(center, outer, b)} ${polar(center, outer - r, b)}`,
    `L${polar(center, inner + r, b)}`,
    `Q${polar(center, inner, b)} ${polar(center, inner, b - i)}`,
    `A${inner} ${inner} 0 ${largeInner} 0 ${polar(center, inner, a + i)}`,
    `Q${polar(center, inner, a)} ${polar(center, inner + r, a)}Z`,
  ].join("");
}

/**
 * One whole and its parts, as a ring with the total in the middle. The legend lists every part
 * with its amount and share, so close ones can still be told apart; the smallest fold into Other.
 */
export function Donut({
  label,
  items,
  format,
  locale = "en-US",
  group = 0.03,
  max = 6,
  size = 200,
  thickness = 28,
  legend = true,
  hidden: hiddenControlled,
  onHiddenChange,
  active: controlled,
  onActiveChange,
  onPick,
  center,
  animate = true,
  loading = false,
  labels: customLabels,
  className,
  ...props
}: DonutProps) {
  const labels = { ...defaultLabels, ...customLabels };
  const id = useId();
  const [own, setOwn] = useState<string | null>(null);
  const { ref: arriveRef, arriving } = useArrive<HTMLElement>();
  const [ownHidden, setOwnHidden] = useState<string[]>([]);
  const hidden = hiddenControlled ?? ownHidden;
  // What the legend last changed, read out once with the new total.
  const [said, setSaid] = useState("");
  const text = (value: number) =>
    typeof format === "function" ? format(value) : new Intl.NumberFormat(locale, format).format(value);
  const percent = (value: number) =>
    new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: value > 0 && value < 0.1 ? 1 : 0 }).format(
      value,
    );

  // Colour follows the part, by its place in `items`, so hiding or reordering never repaints the rest.
  const colorOf = (item: DonutItem) => item.color ?? `var(--qui-chart-${(items.indexOf(item) % 8) + 1})`;
  const sorted = items.filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
  const whole = sorted.reduce((sum, item) => sum + item.value, 0);
  // The smallest parts fold into Other: those under `group`, and any past `max` slices.
  const small = sorted.filter((item, i) => item.value / (whole || 1) < group || i >= max - 1);
  const folds = small.length >= 2 && sorted.length > 2;
  const kept = folds ? sorted.filter((item) => !small.includes(item)) : sorted;
  const all: Slice[] = [
    ...kept.map((item) => ({
      name: item.name,
      value: item.value,
      previous: item.previous ?? null,
      color: colorOf(item),
    })),
    ...(folds
      ? [
          {
            name: labels.other,
            value: small.reduce((sum, item) => sum + item.value, 0),
            previous: small.every((item) => item.previous !== undefined)
              ? small.reduce((sum, item) => sum + (item.previous ?? 0), 0)
              : null,
            color: OTHER,
            members: small.map((item) => item.name),
          },
        ]
      : []),
  ];
  const slices = all.filter((slice) => !hidden.includes(slice.name));
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const totalBefore = slices.every((slice) => slice.previous !== null)
    ? slices.reduce((sum, slice) => sum + (slice.previous ?? 0), 0)
    : 0;
  const share = (slice: Slice) => (total ? slice.value / total : 0);
  // Every part's share, hidden ones at nothing, gliding when the numbers change or a part is hidden.
  const glide = useTween(
    all.map((slice) => (hidden.includes(slice.name) ? 0 : share(slice))),
    animate,
  );
  // How a part's share moved since the period before, in percentage points.
  const moved = (slice: Slice) =>
    totalBefore && slice.previous !== null ? (share(slice) - slice.previous / totalBefore) * 100 : null;
  // Other's parts by name: the first two, then how many more.
  const summary = (names: string[]) =>
    names.length > 2 ? `${names.slice(0, 2).join(", ")} ${labels.more(names.length - 2)}` : names.join(", ");
  const pointsText = (value: number) =>
    labels.points(new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.abs(value)));

  const activeName = controlled !== undefined ? controlled : own;
  const index = activeName === null ? -1 : slices.findIndex((slice) => slice.name === activeName);
  const current = index < 0 ? null : slices[index];
  const setActive = (name: string | null) => {
    setOwn(name);
    onActiveChange?.(name);
  };

  const describe = (slice: Slice) => {
    const bits = [`${slice.name}: ${text(slice.value)}`, percent(share(slice))];
    const change = moved(slice);
    if (change !== null && Math.abs(change) >= 0.05)
      bits.push(`${change > 0 ? labels.up : labels.down} ${pointsText(change)}`);
    if (slice.members) bits.push(labels.includes(slice.members.join(", ")));
    return bits.join(", ");
  };

  const movement = (slice: Slice) => {
    const change = moved(slice);
    if (change === null || Math.abs(change) < 0.05) return null;
    return (
      <span
        data-slot="donut-change"
        className={cn(
          "nums inline-flex shrink-0 items-center gap-0.5 text-xs [&_svg]:size-3",
          change > 0 ? "text-success" : "text-danger",
        )}
      >
        {change > 0 ? <ArrowUpRightIcon weight="bold" /> : <ArrowDownRightIcon weight="bold" />}
        <span className="sr-only">{change > 0 ? labels.up : labels.down}</span>
        {pointsText(change)}
      </span>
    );
  };

  if (loading) {
    return (
      <figure data-slot="donut" aria-label={label} aria-busy className={cn("@container/donut", className)} {...props}>
        <div className="flex flex-col items-center gap-5 @md/donut:flex-row">
          {/* A ring, not a disc, so the placeholder is the shape that is coming. */}
          <Skeleton
            className="shrink-0 rounded-full"
            style={{
              width: size,
              height: size,
              maskImage: `radial-gradient(circle, transparent ${size / 2 - thickness}px, #000 ${size / 2 - thickness + 0.5}px)`,
              WebkitMaskImage: `radial-gradient(circle, transparent ${size / 2 - thickness}px, #000 ${size / 2 - thickness + 0.5}px)`,
            }}
          />
          {legend && (
            <div className="flex w-full flex-1 flex-col gap-2">
              {[0, 1, 2, 3].map((i) => (
                <SkeletonText key={i} className={i % 2 ? "w-3/5" : "w-4/5"} />
              ))}
            </div>
          )}
        </div>
      </figure>
    );
  }

  const outer = size / 2;
  const inner = outer - Math.min(thickness, outer - 8);
  const gap = GAP / ((outer + inner) / 2);
  // Corners rounded in step with the ring's thickness.
  const round = Math.min(6, (outer - inner) * 0.2);
  let angle = 0;
  const shapes = all
    .map((slice, i) => {
      const sweep = (glide[i] ?? 0) * Math.PI * 2;
      const from = angle;
      angle += sweep;
      return { slice, from, to: angle, sweep };
    })
    // A part gliding away is gone once it is too thin to see.
    .filter((shape) => shape.sweep > 0.002);

  const onKeyDown = (event: KeyboardEvent) => {
    if (!slices.length) return;
    const from = index < 0 ? -1 : index;
    const last = slices.length - 1;
    const to = {
      ArrowRight: from + 1 > last ? 0 : from + 1,
      ArrowDown: from + 1 > last ? 0 : from + 1,
      ArrowLeft: from - 1 < 0 ? last : from - 1,
      ArrowUp: from - 1 < 0 ? last : from - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      setActive(slices[to].name);
    } else if (event.key === "Enter" && current) {
      onPick?.(current.name);
    } else if (event.key === "Escape" && current) {
      setActive(null);
    }
  };

  const point: DonutPoint = current
    ? { name: current.name, value: current.value, share: share(current), total }
    : { name: null, value: total, share: 1, total };

  const ring = (
    <div
      data-slot="donut-ring"
      role="slider"
      tabIndex={total ? 0 : -1}
      aria-label={label}
      aria-describedby={`${id}-table`}
      aria-valuemin={0}
      aria-valuemax={Math.max(0, slices.length - 1)}
      aria-valuenow={Math.max(0, index)}
      aria-valuetext={current ? describe(current) : `${labels.total}: ${text(total)}`}
      onKeyDown={onKeyDown}
      onBlur={() => setActive(null)}
      // The slice under the pointer, read off its path; the hole and the corners read nothing.
      onPointerMove={(event) => {
        const name = (event.target as Element).closest("[data-slot=donut-slice]")?.getAttribute("data-name") ?? null;
        if (name !== (current?.name ?? null)) setActive(name);
      }}
      onPointerLeave={() => setActive(null)}
      onClick={() => {
        if (current) onPick?.(current.name);
      }}
      className={cn("focus-ring relative shrink-0 rounded-full", onPick && current && "cursor-pointer")}
      style={{ width: size, height: size }}
    >
      {total ? (
        <svg
          aria-hidden
          viewBox={`0 0 ${size} ${size}`}
          // Arrives a touch smaller and grows into place; overflow shows the slice that lifts out.
          className="motion-arrive absolute inset-0 size-full overflow-visible"
          style={{ "--arrive-scale": 0.96, "--arrive-from": "0 0" } as CSSProperties}
        >
          {shapes.map(({ slice, from, to, sweep }) => {
            // A full ring has no gap; a sliver too thin for its gaps keeps a hairline.
            const trim = shapes.length > 1 ? Math.min(gap / 2, sweep / 4) : 0;
            const d =
              shapes.length === 1
                ? `${arc(outer, outer, inner, 0, Math.PI)}${arc(outer, outer, inner, Math.PI, Math.PI * 2)}`
                : arc(outer, outer, inner, from + trim, to - trim, round);
            // The slice being read moves out a little along its own middle; the rest step back.
            const middle = (from + to) / 2 - Math.PI / 2;
            const lifted = current === slice && shapes.length > 1;
            return (
              <path
                key={slice.name}
                data-slot="donut-slice"
                data-name={slice.name}
                d={d}
                fill={slice.color}
                className={cn("motion-lift", current && current !== slice && "opacity-45")}
                style={{
                  translate: lifted ? `${Math.cos(middle) * LIFT}px ${Math.sin(middle) * LIFT}px` : "0 0",
                }}
              />
            );
          })}
        </svg>
      ) : (
        <div
          className="absolute inset-0 rounded-full border border-dashed border-border"
          style={{ padding: thickness }}
        />
      )}
      <div
        aria-hidden
        data-slot="donut-center"
        className="motion-arrive pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
        style={{ padding: thickness + 8, "--arrive-delay": "60ms" } as CSSProperties}
      >
        {center ? (
          center(point)
        ) : !total ? (
          <span className="text-(length:--qui-text) text-fg-subtle">{labels.noData}</span>
        ) : current ? (
          <>
            <span className="max-w-full truncate text-xs text-fg-muted">{current.name}</span>
            <span className="nums text-xl leading-7 font-semibold tracking-tight">{text(current.value)}</span>
            <span className="nums flex items-center gap-1.5 text-xs text-fg-subtle">
              {labels.ofTotal(percent(share(current)))}
              {movement(current)}
            </span>
            {current.members && (
              <span className="max-w-full truncate text-xs text-fg-subtle">{summary(current.members)}</span>
            )}
          </>
        ) : (
          <>
            <span className="nums text-2xl leading-8 font-semibold tracking-tight">
              <Figure value={total} text={text(total)} animate={animate} />
            </span>
            <span className="text-xs text-fg-muted">{labels.total}</span>
          </>
        )}
      </div>
    </div>
  );

  return (
    <figure
      ref={arriveRef}
      data-slot="donut"
      data-arriving={arriving || undefined}
      aria-label={label}
      className={cn("@container/donut", className)}
      {...props}
    >
      {/* The legend sits beside the ring when there is room, and under it when not. */}
      <div className="flex flex-col items-center gap-5 @md/donut:flex-row">
        {ring}
        {legend && all.length > 0 && (
          <ul data-slot="donut-legend" className="flex w-full min-w-0 flex-1 flex-col gap-0.5">
            {all.map((slice, row) => {
              const off = hidden.includes(slice.name);
              const shown = slices.find((item) => item.name === slice.name);
              return (
                <li
                  key={slice.name}
                  // The legend follows the ring in, a row at a time, all within a breath.
                  className="motion-arrive"
                  style={{ "--arrive-delay": `${80 + Math.min(row, 6) * 25}ms` } as CSSProperties}
                >
                  <button
                    type="button"
                    aria-pressed={!off}
                    aria-label={shown ? describe(shown) : slice.name}
                    // The last part showing stays, so the ring is never empty.
                    disabled={!off && slices.length === 1}
                    onClick={() => {
                      const next = off ? hidden.filter((name) => name !== slice.name) : [...hidden, slice.name];
                      setOwnHidden(next);
                      onHiddenChange?.(next);
                      const left = all
                        .filter((item) => !next.includes(item.name))
                        .reduce((sum, item) => sum + item.value, 0);
                      setSaid(off ? labels.shownNow(slice.name, text(left)) : labels.hiddenNow(slice.name, text(left)));
                    }}
                    onPointerEnter={() => !off && setActive(slice.name)}
                    onPointerLeave={() => setActive(null)}
                    onFocus={() => !off && setActive(slice.name)}
                    onBlur={() => setActive(null)}
                    title={slice.members?.join(", ")}
                    className={cn(
                      "focus-ring motion-control flex h-(--qui-item-h) w-full items-center gap-3 rounded-[4px] px-2 text-left text-(length:--qui-text) hover:bg-surface-hover",
                      current?.name === slice.name && "bg-surface-hover",
                      off && "text-fg-subtle line-through",
                    )}
                  >
                    <span
                      aria-hidden
                      className="size-2.5 shrink-0 rounded-[2px]"
                      style={{ background: off ? "var(--qui-border-strong)" : slice.color }}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {slice.name}
                      {slice.members && <span className="text-fg-subtle"> · {summary(slice.members)}</span>}
                    </span>
                    {shown && movement(shown)}
                    <span className="nums shrink-0 text-right">{text(slice.value)}</span>
                    <span className="nums w-10 shrink-0 text-right text-fg-subtle">
                      {shown ? percent(share(shown)) : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
      {/* Every part, Other's members too, for screen readers. */}
      {/* Hidden in a box: a table is never narrower than its rows, so hidden on its own it would widen the page. */}
      <div className="sr-only">
        <table id={`${id}-table`}>
          <caption>{label}</caption>
          <tbody>
            {sorted.map((item) => (
              <tr key={item.name}>
                <th>{item.name}</th>
                <td>{text(item.value)}</td>
                <td>{percent(whole ? item.value / whole : 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
