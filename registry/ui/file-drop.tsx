"use client";

import { UploadSimpleIcon } from "@phosphor-icons/react/ssr";
import {
  type ComponentProps,
  type DragEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
} from "react";
import { cn } from "@/registry/lib/cn";
import { Button } from "@/registry/ui/button";

/** A file that was turned away, and why. */
export type FileRejection = {
  file: File;
  reason: "type" | "size" | "count";
  /** The reason as a sentence, ready to show. */
  message: string;
};

export type FileDropLabels = {
  title: string;
  choose: string;
  /** A file of a type that is not accepted, given its name and the accepted list. */
  type: (name: string, accept: string) => string;
  /** A file over the limit, given its name, its size and the limit, both written out. */
  size: (name: string, size: string, limit: string) => string;
  /** More files than fit, given how many do. */
  count: (max: number) => string;
};

const defaultLabels: FileDropLabels = {
  title: "Drop a file here",
  choose: "Choose a file",
  type: (name, accept) => `“${name}” is not an accepted type. Accepted: ${accept.replace(/,\s*/g, ", ")}.`,
  size: (name, size, limit) => `“${name}” is ${size}. The most is ${limit}.`,
  count: (max) => (max === 1 ? "Only one file at a time." : `Only ${max} files at a time.`),
};

export type FileDropProps = Omit<ComponentProps<"div">, "title" | "onDrop" | "onPaste"> & {
  /** Called with the files that passed the checks, from a drop, the button or a paste. */
  onFiles: (files: File[]) => void;
  /** Called with the files that were turned away. Their reasons show under the hint either way. */
  onReject?: (rejections: FileRejection[]) => void;
  /** Called with text pasted on the page, like rows copied from a spreadsheet. Needs `paste`. */
  onText?: (text: string) => void;
  /** What it takes, as an input's `accept`: ".csv,.tsv", "image/*" or "application/pdf". */
  accept?: string;
  /** The largest file it takes, in bytes. */
  maxSize?: number;
  /** Takes several files at once. Defaults to false. */
  multiple?: boolean;
  /** The most files it takes at once, with `multiple`. */
  maxFiles?: number;
  /** Takes files pasted anywhere on the page, unless a text field has focus. Defaults to false. */
  paste?: boolean;
  /** Takes a file dropped anywhere in the window, so nobody has to aim. Defaults to false. */
  anywhere?: boolean;
  /** Turns it off. */
  disabled?: boolean;
  /** `sm` is one line, for a field in a form; `md` is the full target. Defaults to md. */
  size?: "sm" | "md";
  /** The headline. Defaults to "Drop a file here". */
  title?: ReactNode;
  /** A quieter line under it, like "CSV or TSV, up to 5 MB". */
  description?: ReactNode;
  /** The words it shows, for other languages. */
  labels?: Partial<FileDropLabels>;
};

const UNITS = ["bytes", "KB", "MB", "GB"];
/** A size as people read it: 1536 is "1.5 KB". */
export function fileSize(bytes: number) {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : Number(value.toFixed(1))} ${UNITS[unit]}`;
}

// The same rules a file input's `accept` follows: an extension, a type, or a family like "image/*".
const accepted = (file: File, accept: string) =>
  accept
    .split(",")
    .map((rule) => rule.trim().toLowerCase())
    .filter(Boolean)
    .some((rule) =>
      rule.startsWith(".")
        ? file.name.toLowerCase().endsWith(rule)
        : rule.endsWith("/*")
          ? file.type.toLowerCase().startsWith(rule.slice(0, -1))
          : file.type.toLowerCase() === rule,
    );

const carriesFiles = (event: { dataTransfer: DataTransfer | null }) =>
  Boolean(event.dataTransfer?.types.includes("Files"));

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement);

/**
 * A place to hand over a file: drop it, choose it with the button, or paste it. Files of the
 * wrong type or size are turned away with the reason. It only collects files; what happens to
 * them is up to `onFiles`. Children sit beside the button, for another way in like a sample file.
 */
export function FileDrop({
  onFiles,
  onReject,
  onText,
  accept,
  maxSize,
  multiple = false,
  maxFiles,
  paste = false,
  anywhere = false,
  disabled = false,
  size = "md",
  title,
  description,
  labels: customLabels,
  className,
  children,
  ...props
}: FileDropProps) {
  const labels = { ...defaultLabels, ...customLabels };
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [refused, setRefused] = useState<FileRejection[]>([]);
  const hint = useId();
  const max = multiple ? (maxFiles ?? Number.POSITIVE_INFINITY) : 1;

  const take = (list: File[]) => {
    if (disabled || !list.length) return;
    const ok: File[] = [];
    const rejections: FileRejection[] = [];
    for (const file of list) {
      if (accept && !accepted(file, accept))
        rejections.push({ file, reason: "type", message: labels.type(file.name, accept) });
      else if (maxSize !== undefined && file.size > maxSize)
        rejections.push({
          file,
          reason: "size",
          message: labels.size(file.name, fileSize(file.size), fileSize(maxSize)),
        });
      else if (ok.length >= max) rejections.push({ file, reason: "count", message: labels.count(max) });
      else ok.push(file);
    }
    setRefused(rejections);
    if (rejections.length) onReject?.(rejections);
    if (ok.length) onFiles(ok);
  };

  const onDrop = (event: DragEvent) => {
    // With `anywhere` the window's own listener takes the drop, so it is not taken twice.
    if (anywhere || !carriesFiles(event)) return;
    event.preventDefault();
    setDragging(false);
    take([...event.dataTransfer.files]);
  };

  // With `anywhere`, the whole window is the target: the page never opens a dropped file itself.
  const windowDrag = useEffectEvent((event: globalThis.DragEvent) => {
    if (disabled || !carriesFiles(event)) return;
    event.preventDefault();
    if (event.type === "drop") {
      setDragging(false);
      take([...(event.dataTransfer?.files ?? [])]);
    } else if (event.type === "dragleave") {
      // Leaving the window has nowhere it is going to.
      if (!event.relatedTarget) setDragging(false);
    } else setDragging(true);
  });
  useEffect(() => {
    if (!anywhere) return;
    const kinds = ["dragenter", "dragover", "dragleave", "drop"] as const;
    for (const kind of kinds) window.addEventListener(kind, windowDrag);
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, windowDrag);
    };
  }, [anywhere]);

  const onPaste = useEffectEvent((event: ClipboardEvent) => {
    if (disabled || typing(event.target)) return;
    const files = [...(event.clipboardData?.files ?? [])];
    if (files.length) {
      event.preventDefault();
      return take(files);
    }
    const text = event.clipboardData?.getData("text/plain");
    if (text && onText) {
      event.preventDefault();
      onText(text);
    }
  });
  useEffect(() => {
    if (!paste) return;
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [paste]);

  const small = size === "sm";
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drop target; the button inside does the same by keyboard
    <div
      data-slot="file-drop"
      data-dragging={dragging || undefined}
      data-disabled={disabled || undefined}
      onDragEnter={(event) => {
        if (!disabled && carriesFiles(event)) setDragging(true);
      }}
      onDragOver={(event) => {
        // Without this the browser refuses the drop.
        if (!disabled && carriesFiles(event)) event.preventDefault();
      }}
      onDragLeave={(event) => {
        // Moving over a child is not leaving.
        if (!anywhere && !event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
      className={cn(
        "motion-control flex rounded-float border border-dashed border-border-strong bg-surface text-(length:--qui-text) leading-5 text-fg",
        "data-[dragging]:border-fg data-[dragging]:bg-surface-hover data-[disabled]:opacity-50",
        small
          ? "flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5"
          : "min-h-56 flex-col items-center justify-center gap-4 p-8 text-center",
        className,
      )}
      {...props}
    >
      <span
        aria-hidden
        className={cn(
          "grid shrink-0 place-items-center rounded-full bg-surface-hover text-fg-muted",
          small ? "size-8 [&_svg]:size-4" : "size-11 [&_svg]:size-5",
        )}
      >
        <UploadSimpleIcon />
      </span>
      <div className={cn("min-w-0", small && "flex-1")}>
        <p className="font-medium">{title ?? labels.title}</p>
        {description && (
          <p id={hint} className={cn("text-fg-muted", small ? "text-xs" : "mt-1")}>
            {description}
          </p>
        )}
        {refused.length > 0 && (
          <div role="alert" className={cn("text-danger", small ? "text-xs" : "mt-2")}>
            {refused.slice(0, 3).map((rejection) => (
              <p key={`${rejection.file.name}:${rejection.reason}`}>{rejection.message}</p>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant={small ? "secondary" : "primary"}
          size={small ? "sm" : "md"}
          disabled={disabled}
          aria-describedby={description ? hint : undefined}
          onClick={() => input.current?.click()}
        >
          {labels.choose}
        </Button>
        {children}
      </div>
      <input
        ref={input}
        type="file"
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          take([...(event.target.files ?? [])]);
          // So choosing the same file again still counts as a change.
          event.target.value = "";
        }}
      />
    </div>
  );
}
