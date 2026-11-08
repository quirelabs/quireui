"use client";

import { ScrollArea as BaseScrollArea } from "@base-ui/react/scroll-area";
import type { ComponentProps } from "react";
import { cn } from "@/registry/lib/cn";

// Fades grow with the hidden amount, up to this size, so a barely-scrolled edge fades barely.
const fadeOf = (size: string, axis: "x" | "y") =>
  `linear-gradient(to ${axis === "y" ? "bottom" : "right"}, transparent 0, #000 min(${size}, var(--scroll-area-overflow-${axis}-start, 0px)), #000 calc(100% - min(${size}, var(--scroll-area-overflow-${axis}-end, 0px))), transparent 100%)`;

const fades = {
  vertical: fadeOf("24px", "y"),
  horizontal: fadeOf("24px", "x"),
  // The glass edge is taller, so the frosted band has room to read.
  glass: fadeOf("40px", "y"),
};

// A frosted band: blur that deepens toward the edge in steps, each layer a band of its own, so it
// reads as one smooth progressive blur rather than a hard line. No tint: the content fades out
// beneath it, so a card, the page or any colour behind shows through and the band never looks pasted on.
const BLURS = [0.5, 1, 2, 4, 8];
const STEP = 100 / (BLURS.length + 1);
const bands = BLURS.map((blur, i) => {
  const last = i === BLURS.length - 1;
  const mask = `linear-gradient(to var(--glass-edge), transparent ${i * STEP}%, #000 ${(i + 1) * STEP}%${last ? "" : `, #000 ${(i + 2) * STEP}%, transparent ${(i + 3) * STEP}%`})`;
  return {
    blur,
    style: {
      backdropFilter: `blur(${blur}px)`,
      WebkitBackdropFilter: `blur(${blur}px)`,
      maskImage: mask,
      WebkitMaskImage: mask,
    },
  };
});

function Glass({ edge }: { edge: "top" | "bottom" }) {
  // Each layer fades on its own: a fading parent would hide the page from the blur until it settled.
  const shown = cn(
    "motion-fade absolute inset-0 opacity-0",
    edge === "top"
      ? "group-data-[overflow-y-start]/scroll-area:opacity-100"
      : "group-data-[overflow-y-end]/scroll-area:opacity-100",
  );
  return (
    <span
      aria-hidden
      data-slot="scroll-area-glass"
      className={cn(
        "pointer-events-none absolute inset-x-0 z-[1] h-10",
        edge === "top" ? "top-0 [--glass-edge:top]" : "bottom-0 [--glass-edge:bottom]",
      )}
    >
      {bands.map((band) => (
        <span key={band.blur} className={shown} style={band.style} />
      ))}
    </span>
  );
}

/**
 * Native scrolling (wheel, touch, keyboard, momentum) with a slim overlay scrollbar that
 * shows while hovering or scrolling, and soft fades at edges that have more content.
 */
export function ScrollArea({
  className,
  viewportClassName,
  viewportProps,
  contentClassName,
  orientation = "vertical",
  fade = true,
  children,
  ...props
}: ComponentProps<typeof BaseScrollArea.Root> & {
  /** Classes for the scrolling element, e.g. max-height. */
  viewportClassName?: string;
  /** Props for the scrolling element itself, like a ref, a role or key handlers, when it is the control. */
  viewportProps?: Omit<ComponentProps<typeof BaseScrollArea.Viewport>, "className" | "children">;
  /** Classes for the wrapper around children, e.g. padding or spacing. */
  contentClassName?: string;
  /** Which ways it scrolls, and so which scroll bars it shows. Defaults to vertical. */
  orientation?: "vertical" | "horizontal" | "both";
  /**
   * Fade edges that have more content. `"glass"` frosts the top and bottom edges too, for a short
   * list inside a card where a soft fade alone is easy to miss.
   */
  fade?: boolean | "glass";
}) {
  const frosted = fade === "glass" && orientation !== "horizontal";
  const mask = frosted
    ? fades.glass
    : fade
      ? fades[orientation === "horizontal" ? "horizontal" : "vertical"]
      : undefined;
  return (
    <BaseScrollArea.Root
      data-slot="scroll-area"
      className={cn("group/scroll-area relative flex min-h-0 flex-col overflow-hidden", className)}
      {...props}
    >
      <BaseScrollArea.Viewport
        {...viewportProps}
        style={{ maskImage: mask, WebkitMaskImage: mask, ...viewportProps?.style }}
        className={cn(
          "min-h-0 flex-1 overscroll-contain rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          viewportClassName,
        )}
      >
        <BaseScrollArea.Content
          // Base UI sizes content to its widest line; a vertical area keeps it to its own width, so text can truncate.
          style={orientation === "vertical" ? { minWidth: 0 } : undefined}
          className={contentClassName}
        >
          {children}
        </BaseScrollArea.Content>
      </BaseScrollArea.Viewport>
      {frosted && (
        <>
          <Glass edge="top" />
          <Glass edge="bottom" />
        </>
      )}
      {orientation !== "horizontal" && <Scrollbar orientation="vertical" />}
      {orientation !== "vertical" && <Scrollbar orientation="horizontal" />}
      {orientation === "both" && <BaseScrollArea.Corner />}
    </BaseScrollArea.Root>
  );
}

function Scrollbar({ orientation }: { orientation: "vertical" | "horizontal" }) {
  const vertical = orientation === "vertical";
  return (
    <BaseScrollArea.Scrollbar
      orientation={orientation}
      className={cn(
        // Overlay, so content never shifts. Lingers briefly after scrolling instead of flickering.
        // motion-exception: the delayed fade-out needs its own delay, which no motion-* utility has.
        "absolute z-10 flex touch-none p-0.5 opacity-0 select-none transition-opacity delay-500 duration-(--qui-duration-base)",
        "data-[hovering]:opacity-100 data-[hovering]:delay-0 data-[scrolling]:opacity-100 data-[scrolling]:delay-0",
        vertical ? "inset-y-0 right-0 w-2.5" : "inset-x-0 bottom-0 h-2.5",
      )}
    >
      <BaseScrollArea.Thumb
        className={cn(
          "motion-control rounded-full bg-fg-subtle/40 hover:bg-fg-subtle/70 active:bg-fg-subtle/80",
          vertical ? "w-full" : "h-full",
        )}
      />
    </BaseScrollArea.Scrollbar>
  );
}
