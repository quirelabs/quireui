"use client";

import { useEffect, useRef, useState } from "react";

const DURATION = 220; // --qui-duration-slow
// The foundation's ease-out, cubic-bezier(0.2, 0.8, 0.2, 1), close enough for numbers.
const ease = (t: number) => 1 - (1 - t) ** 3;

const still = () =>
  typeof window === "undefined" ||
  document.documentElement.dataset.input === "keyboard" ||
  document.documentElement.dataset.motion === "reduced" ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Numbers that glide to new values instead of jumping, for the shapes CSS cannot animate, like a
 * slice's angle or a line's points: 220ms on the foundation's ease-out, only when the values change.
 * From the keyboard or with reduced motion they jump. Pass the same count each time to glide;
 * a different count jumps. NaN marks a missing value, which never glides.
 */
export function useTween(values: number[], enabled = true): number[] {
  const [shown, setShown] = useState(values);
  const from = useRef(values);
  const key = values.join(",");

  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by the values themselves
  useEffect(() => {
    const start = from.current;
    if (!enabled || still() || start.length !== values.length) {
      from.current = values;
      setShown(values);
      return;
    }
    let frame = 0;
    const began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / DURATION);
      // A value that is missing at either end, like a gap in a line, does not glide; it is just there.
      const next = values.map((value, i) =>
        Number.isFinite(start[i]) && Number.isFinite(value) ? start[i] + (value - start[i]) * ease(t) : value,
      );
      from.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [key, enabled]);

  return shown.length === values.length ? shown : values;
}
