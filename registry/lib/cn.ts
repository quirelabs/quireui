import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The foundation's own radius and text steps, so `text-small` is not mistaken for a colour.
const merge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ["control", "float", "inset", "mark", "hair"],
      text: ["body", "small", "caption", "micro"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}
