// no-slot: helpers for the range picker, with no markup. Not a client file, so a server can
// resolve a saved range before it loads the data.
import {
  addDays,
  addMonths,
  type DateRange,
  endOfMonth,
  type PlainDate,
  parseRange,
  parts,
  spanDays,
  startOfMonth,
} from "@/registry/lib/dates";

/** A preset: a phrase the field understands, like "Last 30 days", or your own label and range. */
export type DateRangePreset = string | { label: string; range: (today: PlainDate) => DateRange };

/** The same number of days just before the range, or the same days a year earlier. */
export type DateRangeCompare = "period" | "year";

export type DateRangeValue = DateRange & {
  /** The preset or phrase it came from, like "Last 7 days", when the picker is `rolling`. */
  preset?: string;
  /** What it is compared with, when the picker offers `compare`. */
  compare?: DateRangeCompare;
};

// Phrases that mean other days tomorrow. Typed dates and named months or quarters stay put.
const ROLLING =
  /^(?:(?:last|past|next) \d+ [a-z]+|(?:this|last) (?:week|month|quarter|year)|today|yesterday|ytd|mtd|year to date|month to date)$/;

const normal = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");

/** Whether a phrase moves with the calendar, like "last 7 days" (true) or "q3" (false). */
export const rolls = (phrase: string) => ROLLING.test(normal(phrase));

/** The days a preset covers on a given day. */
export function presetRange(preset: DateRangePreset, today: PlainDate, weekStartsOn = 1): DateRange | null {
  return typeof preset === "string" ? parseRange(preset, today, false, weekStartsOn) : preset.range(today);
}

/**
 * Brings a saved range up to date: a rolling one, like "Last 7 days", moves to the days it covers
 * today. Call it wherever the dates are read, like a server loading a report for a saved view.
 */
export function resolveRange(
  value: DateRangeValue,
  today: PlainDate,
  presets: DateRangePreset[] = [],
  /** The day a week starts on, 0 for Sunday, for "This week" and "Last week". Defaults to Monday. */
  weekStartsOn = 1,
): DateRangeValue {
  if (!value.preset) return value;
  const custom = presets.find(
    (preset) => typeof preset !== "string" && normal(preset.label) === normal(value.preset ?? ""),
  );
  const range = presetRange(custom ?? value.preset, today, weekStartsOn);
  return range ? { ...value, ...range } : value;
}

/** The days a range is compared with, or null when it is not compared. */
export function comparedRange(value: DateRangeValue): DateRange | null {
  if (value.compare === "year") return { from: addMonths(value.from, -12), to: addMonths(value.to, -12) };
  if (value.compare !== "period") return null;
  // Whole months compare with as many whole months before them: March with February, Q2 with Q1.
  if (value.from === startOfMonth(value.from) && value.to === endOfMonth(value.to)) {
    const a = parts(value.from);
    const b = parts(value.to);
    const months = (b.year - a.year) * 12 + b.month - a.month + 1;
    return {
      from: addMonths(value.from, -months),
      to: endOfMonth(addMonths(value.to, -months)),
    };
  }
  const days = spanDays(value);
  return { from: addDays(value.from, -days), to: addDays(value.from, -1) };
}
