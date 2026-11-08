"use client";

import {
  type ComponentProps,
  type CSSProperties,
  createContext,
  type KeyboardEvent,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { useArrive } from "@/registry/lib/arrive";
import { cn } from "@/registry/lib/cn";
import { Skeleton } from "@/registry/ui/skeleton";

/** A state a period can be in, with the word that says it, so colour is never the only cue. */
export type TrackerStatus = {
  key: string;
  label: string;
  /** A status tone, or any CSS colour. */
  tone: "success" | "warning" | "danger" | "info" | "neutral" | (string & {});
};

export type TrackerIncident = {
  title: string;
  /** How long it lasted, in minutes. */
  minutes?: number;
};

export type TrackerPeriod = {
  /** Names the period, like "Nov 3". Unique within the tracker; trackers in a group match on it. */
  label: string;
  /** A status `key`. Without it, the status follows `uptime` and `thresholds`. */
  status?: string;
  /** The share of the period that was up, from 0 to 1, like 0.9994. */
  uptime?: number;
  /** What went wrong, read out with the period and listed under the bars. */
  incidents?: TrackerIncident[];
};

export type TrackerLabels = {
  /** The summary, given the uptime already written as a percentage. */
  uptime: (percent: string) => string;
  /** After the uptime, how many periods it covers. */
  over: (count: number) => string;
  noIncidents: string;
  /** Minutes of an incident, like "42 min". */
  minutes: (count: number) => string;
  more: (count: number) => string;
  noData: string;
};

const defaultLabels: TrackerLabels = {
  uptime: (percent) => `${percent} uptime`,
  over: (count) => `over ${count} days`,
  noIncidents: "No incidents",
  minutes: (count) => `${count} min`,
  more: (count) => `+${count} more`,
  noData: "No data",
};

export const defaultStatuses: TrackerStatus[] = [
  { key: "operational", label: "Operational", tone: "success" },
  { key: "degraded", label: "Degraded", tone: "warning" },
  { key: "outage", label: "Outage", tone: "danger" },
  { key: "maintenance", label: "Maintenance", tone: "info" },
  { key: "none", label: "No data", tone: "neutral" },
];

const tones: Record<string, string> = {
  success: "var(--qui-success)",
  warning: "var(--qui-warning)",
  danger: "var(--qui-danger)",
  info: "var(--qui-info)",
  neutral: "color-mix(in oklab, var(--qui-fg) 14%, var(--qui-surface))",
};

const GAP = 2; // pixels between bars

const GroupContext = createContext<{
  active: string | null;
  setActive: (label: string | null) => void;
} | null>(null);

export type TrackerProps = Omit<ComponentProps<"section">, "children"> & {
  /** The service or thing tracked, shown over the bars, like "API". */
  label: string;
  /** The periods, oldest first; usually days. */
  periods: TrackerPeriod[];
  /** The states a period can be in. Defaults to operational, degraded, outage, maintenance and no data. */
  statuses?: TrackerStatus[];
  /** The least uptime that still counts as operational, and as degraded; below that is an outage. Defaults to 0.999 and 0.99. */
  thresholds?: [number, number];
  /** The narrowest a bar may get, in pixels. Past that the oldest periods drop off, so it fits any width. Defaults to 4. */
  minBarWidth?: number;
  /** The statuses under the bars, with how many periods each had. Defaults to true. */
  legend?: boolean;
  /** Passed to `Intl.NumberFormat`. Defaults to en-US. */
  locale?: string;
  /** The period being read, by its label, when you control it. Inside a `TrackerGroup` they share one. */
  active?: string | null;
  /** Called as the period being read changes, or with null when it is let go. */
  onActiveChange?: (label: string | null) => void;
  /** Called with a period's label when it is clicked or chosen with Enter, like to open its incidents. */
  onPick?: (label: string) => void;
  /** Holds the bars' place while the periods load. */
  loading?: boolean;
  /** Replaces the tracker's words, for other languages. */
  labels?: Partial<TrackerLabels>;
};

/**
 * A row of bars, one per period, each in its status's colour, like uptime per day. It works out the
 * uptime, fits as many recent periods as there is room for, and reads a period out with its incidents.
 */
export function Tracker({
  label,
  periods,
  statuses = defaultStatuses,
  thresholds = [0.999, 0.99],
  minBarWidth = 4,
  legend = true,
  locale = "en-US",
  active: controlled,
  onActiveChange,
  onPick,
  loading = false,
  labels: customLabels,
  className,
  ...props
}: TrackerProps) {
  const labels = { ...defaultLabels, ...customLabels };
  const group = useContext(GroupContext);
  const [own, setOwn] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  // The bars arrive once, rising into place, when the tracker first scrolls into view.
  const { ref: arriveRef, arriving } = useArrive<HTMLElement>();
  const bars = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = bars.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const activeLabel = group ? group.active : controlled !== undefined ? controlled : own;
  const setActive = (next: string | null) => {
    if (group) group.setActive(next);
    else setOwn(next);
    onActiveChange?.(next);
  };

  // As many of the latest periods as fit at the narrowest bar; until measured, all of them.
  const fit = width ? Math.max(1, Math.floor((width + GAP) / (minBarWidth + GAP))) : periods.length;
  const shown = periods.slice(-fit);
  const count = shown.length;
  const last = count - 1;
  const index = activeLabel === null ? -1 : shown.findIndex((period) => period.label === activeLabel);
  const current = index < 0 ? null : shown[index];

  const statusOf = (period: TrackerPeriod) => {
    const key =
      period.status ??
      (period.uptime === undefined
        ? "none"
        : period.uptime >= thresholds[0]
          ? "operational"
          : period.uptime >= thresholds[1]
            ? "degraded"
            : "outage");
    return statuses.find((status) => status.key === key) ?? statuses[statuses.length - 1];
  };
  const colorOf = (status: TrackerStatus) => tones[status.tone] ?? status.tone;
  const percent = (value: number) =>
    new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(
      value,
    );
  const measured = shown.filter((period) => period.uptime !== undefined);
  const uptime = measured.length
    ? measured.reduce((sum, period) => sum + (period.uptime ?? 0), 0) / measured.length
    : null;

  const incidentText = (incident: TrackerIncident) =>
    incident.minutes === undefined ? incident.title : `${incident.title}, ${labels.minutes(incident.minutes)}`;
  const describe = (period: TrackerPeriod) => {
    const bits = [`${period.label}: ${statusOf(period).label}`];
    if (period.uptime !== undefined) bits.push(labels.uptime(percent(period.uptime)));
    for (const incident of period.incidents ?? []) bits.push(incidentText(incident));
    return bits.join(", ");
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!count) return;
    const from = index < 0 ? last : index;
    const to = {
      ArrowLeft: from - 1,
      ArrowDown: from - 1,
      ArrowRight: from + 1,
      ArrowUp: from + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (to !== undefined) {
      event.preventDefault();
      setActive(shown[Math.min(last, Math.max(0, to))].label);
    } else if (event.key === "Enter" && current) {
      onPick?.(current.label);
    } else if (event.key === "Escape" && current) {
      setActive(null);
    }
  };

  const at = (clientX: number, element: HTMLElement) => {
    const box = element.getBoundingClientRect();
    return shown[Math.min(last, Math.max(0, Math.floor(((clientX - box.left) / box.width) * count)))];
  };

  const used = statuses
    .map((status) => ({ status, periods: shown.filter((period) => statusOf(period).key === status.key).length }))
    .filter((entry) => entry.periods > 0);

  return (
    <section
      ref={arriveRef}
      data-slot="tracker"
      data-arriving={arriving || undefined}
      aria-label={label}
      className={cn("flex flex-col gap-2", className)}
      {...props}
    >
      <div className="flex min-h-5 items-baseline justify-between gap-3 text-(length:--qui-text)">
        <span className="truncate font-medium">{label}</span>
        {/* The uptime at rest, or the period being read; one line either way, so nothing moves. */}
        <span aria-hidden className="nums shrink-0 text-[calc(var(--qui-text)-0.0625rem)] text-fg-muted">
          {current ? (
            <>
              {current.label} · <span className="text-fg">{statusOf(current).label}</span>
              {current.uptime !== undefined && ` · ${percent(current.uptime)}`}
            </>
          ) : uptime !== null ? (
            <>
              <span className="text-fg">{labels.uptime(percent(uptime))}</span> {labels.over(count)}
            </>
          ) : null}
        </span>
      </div>

      {loading ? (
        <Skeleton className="h-8 rounded-[2px]" />
      ) : !periods.length ? (
        <div className="grid h-8 place-items-center rounded-[2px] border border-dashed border-border text-xs text-fg-subtle">
          {labels.noData}
        </div>
      ) : (
        <div
          ref={bars}
          data-slot="tracker-bars"
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={index < 0 ? last : index}
          aria-valuetext={describe(current ?? shown[last])}
          onKeyDown={onKeyDown}
          onBlur={() => setActive(null)}
          onPointerMove={(event) => setActive(at(event.clientX, event.currentTarget).label)}
          onPointerDown={(event) => setActive(at(event.clientX, event.currentTarget).label)}
          onPointerLeave={() => setActive(null)}
          onClick={(event) => onPick?.(at(event.clientX, event.currentTarget).label)}
          className={cn("focus-ring motion-arrive flex h-8 touch-pan-y rounded-[2px]", onPick && "cursor-pointer")}
          style={{ gap: GAP, "--arrive-from": "0 4px" } as CSSProperties}
        >
          {shown.map((period) => (
            <span
              key={period.label}
              aria-hidden
              data-status={statusOf(period).key}
              // The bar being read stands a little taller; the rest step back.
              className={cn("motion-lift min-w-0 flex-1 rounded-[2px]", current && current !== period && "opacity-40")}
              style={{ background: colorOf(statusOf(period)), scale: current === period ? "1 1.15" : "1" }}
            />
          ))}
        </div>
      )}

      {/* At rest the span and the legend; while reading, that period's incidents. */}
      <div aria-hidden className="flex min-h-4 items-center gap-3 text-xs text-fg-muted">
        {current ? (
          <span className="truncate">
            {current.incidents?.length
              ? `${incidentText(current.incidents[0])}${current.incidents.length > 1 ? `, ${labels.more(current.incidents.length - 1)}` : ""}`
              : labels.noIncidents}
          </span>
        ) : count ? (
          <>
            <span className="shrink-0">{shown[0].label}</span>
            {legend && (
              <span data-slot="tracker-legend" className="flex min-w-0 flex-1 flex-wrap justify-center gap-x-3">
                {used.map(({ status, periods: days }) => (
                  <span key={status.key} className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="size-2 rounded-[2px]" style={{ background: colorOf(status) }} />
                    {status.label}
                    <span className="nums text-fg-subtle">{days}</span>
                  </span>
                ))}
              </span>
            )}
            <span className="ml-auto shrink-0">{shown[last].label}</span>
          </>
        ) : null}
      </div>

      {/* Every period shown, for screen readers. */}
      {/* Hidden in a box: a table is never narrower than its rows, so hidden on its own it would widen the page. */}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <tbody>
            {shown.map((period) => (
              <tr key={period.label}>
                <th>{period.label}</th>
                <td>{statusOf(period).label}</td>
                <td>{period.uptime === undefined ? "" : percent(period.uptime)}</td>
                <td>{(period.incidents ?? []).map(incidentText).join("; ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export type TrackerGroupProps = ComponentProps<"div"> & {
  /** The period the trackers show, by its label, when you control it. */
  active?: string | null;
  /** Called as the period changes, or with null when it is let go. */
  onActiveChange?: (active: string | null) => void;
};

/**
 * Trackers stacked, like the services on a status page. They share one cursor: reading Nov 3 on one
 * shows Nov 3 on all of them, matched by each period's `label`.
 */
export function TrackerGroup({ active: controlled, onActiveChange, className, ...props }: TrackerGroupProps) {
  const [own, setOwn] = useState<string | null>(null);
  const active = controlled !== undefined ? controlled : own;
  const setActive = (next: string | null) => {
    setOwn(next);
    onActiveChange?.(next);
  };
  return (
    <GroupContext.Provider value={{ active, setActive }}>
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form controls, and this is a list of services */}
      <div data-slot="tracker-group" role="group" className={cn("flex flex-col gap-6", className)} {...props} />
    </GroupContext.Provider>
  );
}
