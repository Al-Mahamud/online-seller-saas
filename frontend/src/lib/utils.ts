import { type ClassValue, clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge only knows Tailwind's own sizes and shadows. Without these, it reads `text-meta` as a
 * text colour and drops it when a colour such as `text-foreground` comes after it (docs/ui-polish.md).
 * Keep in step with the scale and shadows in styles.css.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["meta", "body", "lead", "heading", "title", "display", "display-lg", "figure"],
      shadow: ["float"],
    },
  },
});

/** Joins class names, letting later Tailwind classes override earlier ones (shadcn/ui's helper). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
