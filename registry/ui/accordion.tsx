"use client";

import { Accordion as BaseAccordion } from "@base-ui/react/accordion";
import { CaretDownIcon } from "@phosphor-icons/react/ssr";
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  use,
  useEffect,
  useEffectEvent,
  useId,
  useState,
} from "react";
import { cn } from "@/registry/lib/cn";

type Variant = "line" | "contained";
type Level = 2 | 3 | 4 | 5 | 6;

const AccordionContext = createContext<{ variant: Variant; level: Level; open: (value: string) => void }>({
  variant: "line",
  level: 3,
  open: () => {},
});

export type AccordionProps = Omit<
  ComponentProps<typeof BaseAccordion.Root>,
  "value" | "defaultValue" | "onValueChange"
> & {
  /** The items that are open, by their `value`. */
  value?: string[];
  /** The items open at first, when the accordion keeps its own state. */
  defaultValue?: string[];
  /** Called with the open items when one opens or closes. */
  onValueChange?: (value: string[]) => void;
  /** `line` rules the items off from each other; `contained` puts them in one box. Defaults to line. */
  variant?: Variant;
  /** The heading level of the titles, to fit the page's outline: 3 under an `h2`. Defaults to 3. */
  headingLevel?: Level;
};

/**
 * Sections that open in place, like the questions under a pricing table. Closed text is still
 * found by the browser's find in page, which opens the item it is in, and an item with an `id`
 * opens when a link points at it. One item is open at a time unless `multiple` is set.
 */
export function Accordion({
  value,
  defaultValue,
  onValueChange,
  multiple = false,
  hiddenUntilFound = true,
  variant = "line",
  headingLevel = 3,
  className,
  ...props
}: AccordionProps) {
  const [own, setOwn] = useState(defaultValue ?? []);
  const shown = value ?? own;
  const change = (next: string[]) => {
    if (value === undefined) setOwn(next);
    onValueChange?.(next);
  };
  // An item named in the link opens itself through this.
  const open = (item: string) => {
    if (!shown.includes(item)) change(multiple ? [...shown, item] : [item]);
  };

  return (
    <AccordionContext value={{ variant, level: headingLevel, open }}>
      <BaseAccordion.Root
        data-slot="accordion"
        data-variant={variant}
        value={shown}
        onValueChange={(next) => change(next as string[])}
        multiple={multiple}
        // Closed panels stay in the page, hidden until found, so find in page reaches them.
        hiddenUntilFound={hiddenUntilFound}
        className={cn(
          "w-full text-(length:--qui-text) leading-normal text-fg",
          variant === "line" ? "border-t border-border" : "rounded-float border border-border bg-surface",
          className,
        )}
        {...props}
      />
    </AccordionContext>
  );
}

export type AccordionItemProps = Omit<ComponentProps<typeof BaseAccordion.Item>, "title" | "value"> & {
  /** The line that is always shown, and pressed to open the item. */
  title: ReactNode;
  /** Names the item in the accordion's `value`. Defaults to its `id`, or one made for it. */
  value?: string;
  /** With an `id`, a link ending in `#id` opens the item when the page loads or the link is followed. */
  id?: string;
};

/** One section: its title, and what opens under it. */
export function AccordionItem({ title, value, id, className, children, ...props }: AccordionItemProps) {
  const { variant, level, open } = use(AccordionContext);
  const made = useId();
  const name = value ?? id ?? made;
  const Heading = `h${level}` as const;
  const contained = variant === "contained";

  const follow = useEffectEvent(() => {
    const hash = window.location.hash;
    if (id && (hash === `#${id}` || hash === `#${encodeURIComponent(id)}`)) open(name);
  });
  useEffect(() => {
    if (!id) return;
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [id]);

  return (
    <BaseAccordion.Item
      data-slot="accordion-item"
      id={id}
      value={name}
      className={cn("border-b border-border", contained && "last:border-b-0", className)}
      {...props}
    >
      <BaseAccordion.Header render={<Heading />} className="m-0 flex text-(length:--qui-text) font-medium">
        <BaseAccordion.Trigger
          className={cn(
            // The row follows the density, with room to be a comfortable thing to press.
            "group/trigger focus-ring flex min-h-[calc(var(--qui-item-h)+0.75rem)] w-full cursor-default items-center justify-between gap-4 rounded-control py-2 text-left data-disabled:opacity-50",
            contained && "px-4",
          )}
        >
          <span className="min-w-0">{title}</span>
          <CaretDownIcon
            weight="bold"
            aria-hidden
            className="motion-turn size-[calc(var(--qui-text)-0.0625rem)] shrink-0 text-fg-muted group-hover/trigger:text-fg group-data-panel-open/trigger:rotate-180"
          />
        </BaseAccordion.Trigger>
      </BaseAccordion.Header>
      <BaseAccordion.Panel className="motion-collapse">
        <div data-slot="accordion-content" className={cn("pt-1 pb-4", contained && "px-4")}>
          {children}
        </div>
      </BaseAccordion.Panel>
    </BaseAccordion.Item>
  );
}
