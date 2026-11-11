"use client";

import { CheckIcon, CircleNotchIcon, WarningIcon } from "@phosphor-icons/react/ssr";
import { type ComponentProps, type ReactNode, useState } from "react";
import { cn } from "@/registry/lib/cn";

export type StepItem = {
  /** Names the step in `value` and `onValueChange`. Unique within the steps. */
  value: string;
  /** What the step is called, like "Match columns". */
  label: ReactNode;
  /** A quieter line under the label. Shown in the vertical layout. */
  description?: ReactNode;
  /**
   * `attention` marks a step with something to fix, `loading` one that is working, and `done`
   * checks off the step someone is on, for the last step once it has finished.
   */
  state?: "attention" | "loading" | "done";
  /** Cannot be gone back to, like a payment that has been taken. */
  disabled?: boolean;
};

export type StepsLabels = {
  done: string;
  attention: string;
  loading: string;
};

const defaultLabels: StepsLabels = {
  done: "Done",
  attention: "Needs attention",
  loading: "Working",
};

export type StepsProps = Omit<ComponentProps<"nav">, "children" | "onChange"> & {
  /** Names the steps for screen readers, like "Import". */
  label: string;
  /** The steps, in order. */
  steps: StepItem[];
  /** The step someone is on. */
  value: string;
  /** Called with a step's value when someone goes back to it. Without it the steps only show progress. */
  onValueChange?: (value: string) => void;
  /** `vertical` stacks the steps and shows their descriptions, for a checklist beside a form. Defaults to horizontal. */
  orientation?: "horizontal" | "vertical";
  /** Stops anyone going to another step, like while an import runs. */
  locked?: boolean;
  /** The words screen readers hear for each state, for other languages. */
  labels?: Partial<StepsLabels>;
};

// The marker follows the density, a little smaller than a row.
const marker =
  "nums grid size-[calc(var(--qui-item-h)-0.75rem)] shrink-0 place-items-center rounded-full border text-[calc(var(--qui-text)-0.1875rem)] leading-none [&_svg]:size-[calc(var(--qui-text)-0.125rem)]";

/**
 * Where someone is in a task with a few steps in a row, like an import or a checkout. Steps
 * already visited can be gone back to; the ones ahead cannot be skipped to. In a narrow space
 * only the current step keeps its name.
 */
export function Steps({
  label,
  steps,
  value,
  onValueChange,
  orientation = "horizontal",
  locked = false,
  labels: customLabels,
  className,
  ...props
}: StepsProps) {
  const labels = { ...defaultLabels, ...customLabels };
  const at = Math.max(
    0,
    steps.findIndex((step) => step.value === value),
  );
  // The furthest step reached, so going back still leaves the way forward open.
  const [furthest, setFurthest] = useState(at);
  if (at > furthest) setFurthest(at);
  const vertical = orientation === "vertical";

  return (
    <nav
      data-slot="steps"
      data-orientation={orientation}
      aria-label={label}
      // The steps read their own width, not the window's, so they fold inside a narrow panel too.
      className={cn("@container/steps w-full text-(length:--qui-text) leading-5 text-fg", className)}
      {...props}
    >
      <ol className={cn("flex", vertical ? "flex-col" : "items-center")}>
        {steps.map((step, i) => {
          const current = i === at;
          const done = i < at;
          const reachable = Boolean(onValueChange) && !locked && !current && !step.disabled && i <= furthest;
          const state = step.state ?? (done ? "done" : undefined);
          const last = i === steps.length - 1;
          const content = (
            <>
              <span
                data-slot="steps-marker"
                className={cn(
                  marker,
                  state === "attention"
                    ? "border-danger text-danger"
                    : current
                      ? "border-primary bg-primary text-primary-fg"
                      : done || i <= furthest
                        ? "border-fg-muted text-fg"
                        : "border-border-strong text-fg-muted",
                )}
              >
                {state === "attention" ? (
                  <WarningIcon weight="fill" className="motion-stamp" />
                ) : state === "loading" ? (
                  // motion-exception: a spinner turns for as long as the step is working
                  <CircleNotchIcon className="animate-spin" />
                ) : state === "done" ? (
                  <CheckIcon weight="bold" className="motion-stamp" />
                ) : (
                  i + 1
                )}
              </span>
              <span
                className={cn(
                  "min-w-0",
                  vertical ? cn("flex flex-col", !last && "pb-5") : !current && "@max-md/steps:sr-only",
                )}
              >
                <span
                  className={cn(
                    "block truncate",
                    current ? "font-medium text-fg" : "text-fg-muted group-hover/step:text-fg",
                  )}
                >
                  {step.label}
                </span>
                {vertical && step.description && (
                  <span className="mt-0.5 text-[calc(var(--qui-text)-0.0625rem)] text-fg-muted">
                    {step.description}
                  </span>
                )}
              </span>
              {state && <span className="sr-only">, {labels[state]}</span>}
            </>
          );
          const row = cn(
            "flex min-w-0 rounded-control text-left",
            vertical ? "w-full items-start gap-3" : "items-center gap-2 py-1 pr-2 pl-1",
            // Folded to numbers, the other steps hold their size so the current name is cut last.
            !vertical && !current && "@max-md/steps:shrink-0",
          );
          return (
            <li
              key={step.value}
              data-slot="steps-step"
              data-state={current ? "current" : (state ?? "upcoming")}
              aria-current={current ? "step" : undefined}
              className={cn(
                "relative flex min-w-0",
                vertical ? "w-full" : "items-center",
                // Folded, only the current step can give up width, so its name is the last thing cut.
                !vertical && !current && "@max-md/steps:shrink-0",
              )}
            >
              {reachable ? (
                <button
                  type="button"
                  onClick={() => onValueChange?.(step.value)}
                  className={cn(row, "group/step focus-ring cursor-default hover:bg-surface-hover")}
                >
                  {content}
                </button>
              ) : (
                <span className={row}>{content}</span>
              )}
              {!last &&
                (vertical ? (
                  // Runs from under this marker to the next one.
                  <span
                    aria-hidden
                    className={cn(
                      "absolute top-[calc(var(--qui-item-h)-0.5rem)] bottom-1 left-[calc((var(--qui-item-h)-0.75rem)/2)] w-px",
                      done ? "bg-fg-muted" : "bg-border",
                    )}
                  />
                ) : (
                  <span
                    aria-hidden
                    className={cn(
                      // The lines give way long before a name is cut short.
                      "mx-1 h-px w-10 min-w-3 shrink-[99] @max-md/steps:w-3 @max-md/steps:shrink-0",
                      done ? "bg-fg-muted" : "bg-border",
                    )}
                  />
                ))}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
