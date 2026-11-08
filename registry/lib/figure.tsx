"use client";

import { useEffect, useState } from "react";

const SETTLE = 300; // after a figure's digits have moved, it goes back to plain text

type Move = { from: string; roll: "up" | "down" };

/**
 * A number whose changed digits slide a few pixels in from the way it moved, when new data
 * arrives. Only digits that changed move; nothing counts up, and it is still on first render,
 * while `still` (like while a point is being read) and right after. At rest it is plain text, so
 * it copies, finds and reads as one number. Needs the `motion-digit` utility from the foundation.
 */
export function Figure({
  value,
  text,
  still = false,
  animate = true,
}: {
  /** The number, to tell which way it moved. */
  value: number;
  /** The number as it reads, like "$43,412". */
  text: string;
  /** The number is following a pointer or keys, so it changes without moving. */
  still?: boolean;
  animate?: boolean;
}) {
  const [last, setLast] = useState({ text, value, still });
  const [move, setMove] = useState<Move | null>(null);
  if (last.text !== text || last.still !== still) {
    setLast({ text, value, still });
    if (last.text !== text)
      setMove(
        animate && !still && !last.still && value !== last.value
          ? { from: last.text, roll: value > last.value ? "up" : "down" }
          : null,
      );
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
