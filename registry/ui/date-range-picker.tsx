"use client";

import { CalendarBlankIcon, CheckIcon } from "@phosphor-icons/react/ssr";
import { type KeyboardEvent, type Ref, useId, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/registry/lib/cn";
import {
  addDays,
  type DateRange,
  firstDayOfWeek,
  isPlain,
  type PlainDate,
  parseRange,
  parts,
  spanDays,
  startOfMonth,
  todayPlain,
} from "@/registry/lib/dates";
import { Button } from "@/registry/ui/button";
import { Calendar } from "@/registry/ui/date-picker";
import { Input } from "@/registry/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/registry/ui/popover";
import {
  comparedRange,
  type DateRangeCompare,
  type DateRangePreset,
  type DateRangeValue,
  presetRange,
  resolveRange,
  rolls,
} from "./date-range";

export {
  comparedRange,
  type DateRangeCompare,
  type DateRangePreset,
  type DateRangeValue,
  resolveRange,
} from "./date-range";
// Re-exported from the import above: the CLI rewrites lib paths in imports, not in `export from`.
export type { DateRange };

// Built at noon UTC and formatted in UTC, so no timezone can tip a date into another day.
const asDate = (date: PlainDate) => {
  const { year, month, day } = parts(date);
  return new Date(Date.UTC(year, month - 1, day, 12));
};

const dayFirstIn = (locale: string) =>
  new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "numeric",
    timeZone: "UTC",
  })
    .formatToParts(new Date(Date.UTC(2026, 9, 3, 12)))
    .find((part) => part.type === "day" || part.type === "month")?.type === "day";

// Today and the screen width are read on the client only; the server and hydration see null
// and a wide screen, and the client catches up right after.
const never = () => () => {};
const useToday = () => useSyncExternalStore(never, todayPlain, () => null as PlainDate | null);
const watchWidth = (update: () => void) => {
  const query = window.matchMedia("(min-width: 40rem)");
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
};
const useWide = () =>
  useSyncExternalStore(
    watchWidth,
    () => window.matchMedia("(min-width: 40rem)").matches,
    () => true,
  );

const defaultPresets: DateRangePreset[] = [
  "Today",
  "Last 7 days",
  "Last 30 days",
  "This month",
  "Last month",
  "This quarter",
  "Last quarter",
  "Year to date",
];

/** Every word the range picker shows, for apps in another language. */
export type DateRangePickerLabels = {
  invalid: string;
  openCalendar: string;
  previousMonth: string;
  nextMonth: string;
  /** How a length reads, e.g. `(n) => \`${n} days\``. */
  days: (count: number) => string;
  /** Shown in the footer while nothing is picked. */
  pickStart: string;
  /** Shown in the footer before the second day is picked. */
  pickEnd: string;
  clear: string;
  apply: string;
  cancel: string;
  /** Names the presets for screen readers. */
  presets: string;
  compareWith: string;
  previousPeriod: string;
  previousYear: string;
  /** How the compared range reads in the footer, e.g. `(range) => \`vs ${range}\``. */
  versus: (range: string) => string;
};

const defaultLabels: DateRangePickerLabels = {
  invalid: "Not a range",
  openCalendar: "Open calendar",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  days: (n) => (n === 1 ? "1 day" : `${n} days`),
  pickStart: "Pick the first day",
  pickEnd: "Now pick the last day",
  clear: "Clear",
  apply: "Apply",
  cancel: "Cancel",
  presets: "Presets",
  compareWith: "Compare with",
  previousPeriod: "Previous period",
  previousYear: "Previous year",
  versus: (range) => `vs ${range}`,
};

/** What the picker and the panel share: what can be picked, and how it reads. */
type DateRangeOptions = {
  /**
   * Quick choices beside the calendar. Phrases the field understands ("Last 30 days", "Q3",
   * "This year") work as they are; anything else takes a label and a function. Pass an empty
   * list to leave them out.
   */
  presets?: DateRangePreset[];
  /**
   * Keeps rolling presets and phrases, like "Last 7 days", in the value as `preset`, so a saved
   * range still means the last 7 days tomorrow. The field shows the phrase with its dates beside
   * it; read the dates with `resolveRange`.
   */
  rolling?: boolean;
  /** Offers a comparison with the previous period or the previous year, kept in the value as `compare`. */
  compare?: boolean;
  /** Holds what is picked until Apply is pressed. For places where every change loads data, like a report. */
  apply?: boolean;
  /** Days before this cannot be picked. */
  min?: PlainDate;
  /** Days after this cannot be picked. */
  max?: PlainDate;
  /** Any other day that cannot start or end a range. */
  isDateDisabled?: (date: PlainDate) => boolean;
  /** The shortest range, in days, counting both ends. */
  minDays?: number;
  /** The longest range, in days, counting both ends. */
  maxDays?: number;
  /** Whether a range may run across disabled days. Turn it off for bookings, where every night must be free. Defaults to true. */
  spanDisabled?: boolean;
  /** Formats the dates and the calendar, and decides what "3/10" means. Defaults to en-US. */
  locale?: string;
  /** 0 for Sunday, 1 for Monday. Defaults to the locale's own first day. */
  weekStartsOn?: number;
  /** The words it shows, for other languages. Any you leave out stay in English. */
  labels?: Partial<DateRangePickerLabels>;
};

const sameDays = (a?: DateRange | null, b?: DateRange | null) => a?.from === b?.from && a?.to === b?.to;
const sameValue = (a: DateRangeValue | null, b: DateRangeValue | null) =>
  sameDays(a, b) && a?.preset === b?.preset && a?.compare === b?.compare;

/** The rules both the picker and the panel go by: what is allowed, and how ranges read. */
function rulesFor(options: DateRangeOptions, today: PlainDate | null) {
  const {
    presets = defaultPresets,
    rolling,
    min,
    max,
    isDateDisabled,
    minDays,
    maxDays,
    spanDisabled = true,
    locale = "en-US",
  } = options;
  // "This week" starts on the day the calendar shows a week starting.
  const weekStart = options.weekStartsOn ?? firstDayOfWeek(locale);
  const long = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  const short = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  // formatRange writes "Oct 1 – 20, 2026", sharing what both ends have in common. Servers and
  // browsers put different spaces around the dash, so they are made plain to hydrate cleanly.
  const format = (r: DateRange, size: "long" | "short" = "long") =>
    isPlain(r.from) && isPlain(r.to)
      ? (size === "long" ? long : short).formatRange(asDate(r.from), asDate(r.to)).replace(/[  ]/g, " ")
      : "";
  const free = (date: PlainDate) =>
    (min === undefined || date >= min) && (max === undefined || date <= max) && !isDateDisabled?.(date);
  const allowed = (r: DateRange) => {
    const length = spanDays(r);
    if (!free(r.from) || !free(r.to)) return false;
    if ((minDays && length < minDays) || (maxDays && length > maxDays)) return false;
    if (spanDisabled || !isDateDisabled) return true;
    for (let i = 1; i < length - 1; i++) if (isDateDisabled(addDays(r.from, i))) return false;
    return true;
  };
  // A preset or typed phrase that rolls stays in the value as the phrase, in its own words.
  const withPreset = (r: DateRange, phrase: string): DateRangeValue => {
    const label =
      presets
        .map((preset) => (typeof preset === "string" ? preset : preset.label))
        .find((label) => label.toLowerCase() === phrase.trim().toLowerCase()) ??
      phrase
        .trim()
        .replace(/^./, (c) => c.toUpperCase())
        .replace(/\s+/g, " ");
    const keep = rolling && (rolls(phrase) || presets.some((p) => typeof p !== "string" && p.label === label));
    return keep ? { ...r, preset: label } : { ...r };
  };
  return {
    presets,
    format,
    allowed,
    withPreset,
    resolve: (value: DateRangeValue | null) =>
      value && rolling && today ? resolveRange(value, today, presets, weekStart) : value,
    shown: (value: DateRangeValue | null) => (!value ? "" : rolling && value.preset ? value.preset : format(value)),
    read: (text: string) => parseRange(text, today ?? todayPlain(), dayFirstIn(locale), weekStart),
    weekStart,
  };
}

type Rules = ReturnType<typeof rulesFor>;

/**
 * A field to type a range into: it shows what it read, "→ Oct 1 – 20 · 20 days", takes it on
 * Enter or when you leave, and puts back the last range on Esc.
 */
function useRangeField(
  rules: Rules,
  labels: DateRangePickerLabels,
  current: DateRangeValue | null,
  onCommit: (value: DateRangeValue | null) => void,
) {
  const hintId = useId();
  const [text, setText] = useState(rules.shown(current));
  const [editing, setEditing] = useState(false);
  const [seen, setSeen] = useState(current);
  if (!sameValue(current, seen)) {
    setSeen(current);
    if (!editing) setText(rules.shown(current));
  }
  const read = editing && text.trim() ? rules.read(text) : null;
  const hint =
    !editing || !text.trim() || text === rules.shown(current) || sameDays(read, current)
      ? null
      : read && rules.allowed(read)
        ? read
        : "invalid";

  const take = (next: DateRangeValue | null) => {
    onCommit(next);
    setText(rules.shown(next));
    setEditing(false);
  };
  const typed = (r: DateRange) => ({
    ...rules.withPreset(r, text),
    compare: current?.compare,
  });
  const restore = () => {
    setText(rules.shown(current));
    setEditing(false);
  };

  return {
    editing,
    hint: hint && (
      <span
        id={hintId}
        aria-live="polite"
        className={cn("text-caption whitespace-nowrap", hint === "invalid" ? "text-danger" : "text-fg-subtle")}
      >
        {hint === "invalid" ? labels.invalid : `→ ${rules.format(hint, "short")} · ${labels.days(spanDays(hint))}`}
      </span>
    ),
    /** Spread on the Input. Returns true from onKeyDown when it handled the key. */
    input: {
      value: text,
      "aria-describedby": hint ? hintId : undefined,
      "aria-invalid": hint === "invalid" || undefined,
      autoComplete: "off",
      onValueChange: (next: string) => {
        setText(next);
        setEditing(true);
      },
      onBlur: () => {
        if (!editing) return;
        if (!text.trim()) take(null);
        else if (read && rules.allowed(read)) take(typed(read));
        else restore();
      },
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter" && editing) {
        event.preventDefault();
        if (!text.trim()) take(null);
        else if (read && rules.allowed(read)) {
          take(typed(read));
          const input = event.currentTarget;
          requestAnimationFrame(() => input.select());
        }
        return true;
      }
      if (event.key === "Escape" && editing) {
        event.preventDefault();
        event.stopPropagation();
        restore();
        return true;
      }
      return false;
    },
  };
}

// Arrow keys, Home and End move along a group of buttons, so the group is one stop for Tab.
const rove = (event: KeyboardEvent<HTMLElement>) => {
  const steps: Record<string, number> = {
    ArrowDown: 1,
    ArrowRight: 1,
    ArrowUp: -1,
    ArrowLeft: -1,
  };
  const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
  const at = items.indexOf(document.activeElement as HTMLButtonElement);
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? items.length - 1
        : event.key in steps
          ? (at + steps[event.key] + items.length) % items.length
          : -1;
  if (next === -1) return;
  event.preventDefault();
  items[next]?.focus();
};

const railItem =
  "motion-control focus-ring flex h-(--qui-item-h) shrink-0 items-center justify-between gap-2 rounded-control px-2 text-left text-small whitespace-nowrap text-fg-muted hover:bg-surface-hover hover:text-fg disabled:pointer-events-none disabled:opacity-50 aria-pressed:font-medium aria-pressed:text-fg [&_svg]:size-3.5";

export type DateRangePanelProps = DateRangeOptions & {
  /** The range in force, as `{ from, to }` in "YYYY-MM-DD", or null. */
  value: DateRangeValue | null;
  /** Called with each final choice: the second day, a preset, a comparison, Apply or Clear. */
  onValueChange: (value: DateRangeValue | null) => void;
  /** Called when a choice is complete, so whatever holds the panel can close. */
  onDone?: () => void;
  /** Adds a field above the calendar to type a range into, for a panel that has no field of its own. */
  typing?: boolean;
  /** The typing field's placeholder. Defaults to "Type a range, like “last 30 days”". */
  placeholder?: string;
  /** The panel's root, e.g. to find the day to focus when its popover opens. */
  ref?: Ref<HTMLDivElement>;
  className?: string;
};

/**
 * The inside of the range picker on its own: presets, months that preview the range as you
 * point, and a footer with its length. Put it in your own popover, like a filter's.
 */
export function DateRangePanel({
  value,
  onValueChange,
  onDone,
  typing,
  placeholder = "Type a range, like “last 30 days”",
  ref,
  className,
  ...options
}: DateRangePanelProps) {
  const {
    compare,
    apply,
    min,
    max,
    isDateDisabled,
    minDays,
    maxDays,
    spanDisabled = true,
    locale = "en-US",
    weekStartsOn,
  } = options;
  const labels = { ...defaultLabels, ...options.labels };
  const today = useToday();
  const wide = useWide();
  const rules = rulesFor(options, today);
  const current = rules.resolve(value);

  // Where the calendar opens: on the range, keeping both ends in view when it ends next month.
  const start = current?.from ?? today ?? "2000-01-01";
  const [month, setMonth] = useState<PlainDate | null>(null);
  const [focused, setFocused] = useState<PlainDate | null>(null);
  const shownMonth =
    month ?? startOfMonth(current && wide && current.to.slice(0, 7) > current.from.slice(0, 7) ? current.from : start);
  // The first day picked, while the pointer looks for the last one.
  const [anchor, setAnchor] = useState<PlainDate | null>(null);
  const [hovered, setHovered] = useState<PlainDate | null>(null);
  // With `apply`, what is picked waits here until Apply.
  const [draft, setDraft] = useState<DateRangeValue | null | undefined>();
  // The comparison chosen while there is no range yet to keep it on.
  const [mode, setMode] = useState(current?.compare);
  const [presetStop, setPresetStop] = useState<string | null>(null);
  const [compareStop, setCompareStop] = useState<DateRangeCompare | null>(null);
  const working = apply && draft !== undefined ? draft : current;

  // Picks and presets land in the draft with `apply`, and take effect at once without it.
  const choose = (next: DateRangeValue | null, done: boolean) => {
    if (apply) setDraft(next);
    else {
      onValueChange(next);
      if (done) onDone?.();
    }
  };

  const field = useRangeField(rules, labels, current, (next) => {
    onValueChange(next);
    onDone?.();
  });

  const pick = (date: PlainDate) => {
    if (!anchor) {
      setAnchor(date);
      return;
    }
    setAnchor(null);
    setHovered(null);
    const r = anchor <= date ? { from: anchor, to: date } : { from: date, to: anchor };
    // Picking the first day again with a minimum length starts over.
    if (!rules.allowed(r)) return;
    choose({ ...r, compare: mode }, true);
  };

  // While picking, days that would make a range too short, too long, or run into a disabled
  // day are off.
  const fence = (step: 1 | -1) => {
    if (!anchor || spanDisabled || !isDateDisabled) return undefined;
    let date = anchor;
    for (let i = 0; i < 1000; i++) {
      date = addDays(date, step);
      if ((min && date < min) || (max && date > max)) return undefined;
      if (isDateDisabled(date)) return date;
    }
    return undefined;
  };
  const before = fence(-1);
  const after = fence(1);
  const blocked = (date: PlainDate) => {
    if (!anchor || date === anchor) return false;
    const length = spanDays(date < anchor ? { from: date, to: anchor } : { from: anchor, to: date });
    return (
      (!!minDays && length < minDays) ||
      (!!maxDays && length > maxDays) ||
      (!!before && date <= before) ||
      (!!after && date >= after)
    );
  };

  // While picking, the band runs from the first day to the one under the pointer or keyboard;
  // a day that cannot end the range previews nothing past the first day.
  const point = hovered ?? focused ?? start;
  const reach = blocked(point) ? anchor : point;
  const selected =
    anchor && reach ? (anchor <= reach ? { from: anchor, to: reach } : { from: reach, to: anchor }) : working;
  const compared = !anchor && working ? comparedRange(working) : null;

  const choices = rules.presets.flatMap((preset) => {
    const label = typeof preset === "string" ? preset : preset.label;
    const r = presetRange(preset, today ?? todayPlain(), rules.weekStart);
    return r ? [{ label, range: r }] : [];
  });
  const activePreset = choices.find((choice) =>
    working?.preset ? choice.label === working.preset : sameDays(choice.range, working),
  )?.label;
  const firstOpen = choices.find((choice) => rules.allowed(choice.range))?.label;
  const presetTab = presetStop ?? activePreset ?? firstOpen;
  const compareTab = compareStop ?? mode ?? "period";

  const setCompare = (next: DateRangeCompare | undefined) => {
    setMode(next);
    if (working) choose({ ...working, compare: next }, false);
  };

  return (
    <div ref={ref} data-slot="date-range-panel" className={cn("flex flex-col", className)}>
      {typing && (
        <div className="border-b border-border p-2">
          <Input
            aria-label={placeholder}
            placeholder={placeholder}
            {...field.input}
            onKeyDown={field.onKeyDown}
            trailing={field.hint}
          />
        </div>
      )}
      <div className="flex max-sm:flex-col">
        {(choices.length > 0 || compare) && (
          <div
            data-slot="date-range-panel-presets"
            className="flex flex-col gap-2 border-border p-2 max-sm:flex-row max-sm:overflow-x-auto max-sm:border-b max-sm:[contain:inline-size] max-sm:[scrollbar-width:none] sm:w-40 sm:border-r"
          >
            {choices.length > 0 && (
              // Presets pick a whole range in one click; the one that matches the value is checked.
              // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lay its items out in a row on phones
              <div
                role="group"
                aria-label={labels.presets}
                onKeyDown={rove}
                className="flex flex-col gap-0.5 max-sm:flex-row"
              >
                {choices.map(({ label, range }) => {
                  const active = label === activePreset;
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={active}
                      disabled={!rules.allowed(range)}
                      tabIndex={label === presetTab ? 0 : -1}
                      onFocus={() => setPresetStop(label)}
                      onClick={() => {
                        setAnchor(null);
                        choose({ ...rules.withPreset(range, label), compare: mode }, true);
                      }}
                      className={railItem}
                    >
                      {label}
                      {active && <CheckIcon weight="bold" className="max-sm:hidden" />}
                    </button>
                  );
                })}
              </div>
            )}
            {compare && (
              // A second range to read the first against, drawn as a line under its days.
              // biome-ignore lint/a11y/useSemanticElements: a fieldset cannot lay its items out in a row on phones
              <div
                role="group"
                aria-label={labels.compareWith}
                onKeyDown={rove}
                className="flex flex-col gap-0.5 border-border max-sm:flex-row max-sm:items-center max-sm:border-l max-sm:pl-2 sm:mt-auto sm:border-t sm:pt-2"
              >
                <span aria-hidden className="px-2 py-1 text-caption whitespace-nowrap text-fg-subtle max-sm:py-0">
                  {labels.compareWith}
                </span>
                {(
                  [
                    ["period", labels.previousPeriod],
                    ["year", labels.previousYear],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={mode === key}
                    tabIndex={key === compareTab ? 0 : -1}
                    onFocus={() => setCompareStop(key)}
                    onClick={() => setCompare(mode === key ? undefined : key)}
                    className={railItem}
                  >
                    {label}
                    {mode === key && <CheckIcon weight="bold" className="max-sm:hidden" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="p-3">
          <Calendar
            month={shownMonth}
            onMonthChange={setMonth}
            focused={focused ?? start}
            onFocusedChange={setFocused}
            selected={selected}
            compared={compared}
            onPick={pick}
            onHover={setHovered}
            today={today ?? ""}
            min={min}
            max={max}
            isDateDisabled={(date) => !!isDateDisabled?.(date) || blocked(date)}
            locale={locale}
            weekStartsOn={weekStartsOn ?? firstDayOfWeek(locale)}
            months={wide ? 2 : 1}
            labels={labels}
          />
        </div>
      </div>
      {/* What is picked so far, how long it is, and what it is compared with. It wraps rather
          than widen the panel past the calendar. */}
      <div className="flex min-h-11 [contain:inline-size] flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-1.5 text-small">
        <span aria-live="polite" className="nums flex flex-wrap items-center gap-x-3 text-fg-muted">
          {anchor ? (
            labels.pickEnd
          ) : selected ? (
            <>
              <span>
                {rules.format(selected)} · {labels.days(spanDays(selected))}
              </span>
              {compared && (
                <span className="flex items-center gap-1.5 text-fg-subtle">
                  <span className="h-0.5 w-3 rounded-full bg-fg-subtle" />
                  {labels.versus(rules.format(compared))}
                </span>
              )}
            </>
          ) : (
            labels.pickStart
          )}
        </span>
        <span className="ml-auto flex gap-1.5">
          {working && !anchor && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setAnchor(null);
                choose(null, true);
              }}
            >
              {labels.clear}
            </Button>
          )}
          {apply && (
            <>
              <Button size="sm" onClick={() => onDone?.()}>
                {labels.cancel}
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={!!anchor}
                onClick={() => {
                  if (draft !== undefined) onValueChange(draft);
                  onDone?.();
                }}
              >
                {labels.apply}
              </Button>
            </>
          )}
        </span>
      </div>
    </div>
  );
}

export type DateRangePickerProps = DateRangeOptions & {
  /** The chosen range as `{ from, to }` in "YYYY-MM-DD", or null. */
  value?: DateRangeValue | null;
  /** The range to start with when it manages its own state. */
  defaultValue?: DateRangeValue | null;
  /** Called with the new range, or null when cleared. */
  onValueChange?: (value: DateRangeValue | null) => void;
  /** Defaults to "Type or pick a range". */
  placeholder?: string;
  /** Sends the range with a form, as `{name}From` and `{name}To` in "YYYY-MM-DD", and the compared range as `{name}CompareFrom` and `{name}CompareTo`. */
  name?: string;
  /** Turns the field and its calendar off. */
  disabled?: boolean;
  /** Names the field when there is no visible label. */
  "aria-label"?: string;
  /** For a `<label htmlFor>` to point at the field. */
  id?: string;
  className?: string;
};

/**
 * A range of dates you can type or pick. Typing reads "last 7 days", "this month", "q3" and
 * "oct 1-20"; the calendar shows two months with presets beside them, and previews the range
 * as you point at its last day.
 */
export function DateRangePicker({
  value,
  defaultValue = null,
  onValueChange,
  placeholder = "Type or pick a range",
  name,
  disabled,
  "aria-label": ariaLabel,
  id,
  className,
  ...options
}: DateRangePickerProps) {
  const labels = { ...defaultLabels, ...options.labels };
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [inner, setInner] = useState<DateRangeValue | null>(defaultValue);
  const stored = value !== undefined ? value : inner;
  const today = useToday();
  const rules = rulesFor(options, today);
  // A rolling range shows the days it covers today, whatever days it was saved with.
  const current = rules.resolve(stored);
  const [open, setOpen] = useState(false);

  const commit = (next: DateRangeValue | null) => {
    if (value === undefined) setInner(next);
    if (!sameValue(next, stored)) onValueChange?.(next);
  };
  const field = useRangeField(rules, labels, current, commit);
  const compared = current ? comparedRange(current) : null;

  return (
    <div data-slot="date-range-picker" className={cn("w-full", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <Input
          ref={inputRef}
          id={id}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={ariaLabel}
          {...field.input}
          onKeyDown={(event) => {
            if (field.onKeyDown(event)) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setOpen(true);
            }
          }}
          trailing={
            <span className="flex items-center gap-1.5">
              {field.hint ||
                // A rolling range names its phrase in the field and its days here.
                (!field.editing && options.rolling && today && current?.preset && (
                  <span className="nums text-caption whitespace-nowrap text-fg-subtle">
                    {rules.format(current, "short")}
                  </span>
                ))}
              <PopoverTrigger
                render={
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={labels.openCalendar}
                    disabled={disabled}
                    className="-mr-1.5 size-7"
                  />
                }
              >
                <CalendarBlankIcon />
              </PopoverTrigger>
            </span>
          }
        />
        <PopoverContent
          align="end"
          size="auto"
          className="p-0 max-sm:max-w-[calc(100vw-1rem)]"
          // The grid takes focus on its chosen or current day, and closing hands it back to the field.
          initialFocus={() =>
            panelRef.current?.querySelector<HTMLElement>("[data-slot=calendar] [data-date][tabindex='0']") ?? null
          }
          finalFocus={inputRef}
        >
          <DateRangePanel
            ref={panelRef}
            {...options}
            value={current}
            onValueChange={commit}
            onDone={() => setOpen(false)}
          />
        </PopoverContent>
      </Popover>
      {name && (
        <>
          <input type="hidden" name={`${name}From`} value={current?.from ?? ""} />
          <input type="hidden" name={`${name}To`} value={current?.to ?? ""} />
          {compared && (
            <>
              <input type="hidden" name={`${name}CompareFrom`} value={compared.from} />
              <input type="hidden" name={`${name}CompareTo`} value={compared.to} />
            </>
          )}
        </>
      )}
    </div>
  );
}
