import { CalendarDays } from "lucide-react";
import { type ComponentProps, useId } from "react";
import { Label } from "@/components/ui/label";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";

type DateFieldProps = {
  label: string;
  /** "2026-12-20", or "" for no date yet. */
  value: string;
  /** Classes for the label, like a smaller size where space is short. */
  labelClassName?: string;
  /** Classes for the visible box, like its height and corners. */
  boxClassName?: string;
} & Omit<ComponentProps<"input">, "type" | "value" | "id">;

/**
 * A date input that says its date in the language on screen (docs/ui-polish.md). Browsers draw a date
 * input in their own locale, so a Bangla screen showed 12/20/2026. Here the real input lies, invisible,
 * over a box that shows useFormat's date, and opens the browser's own picker on a tap or click. Screen
 * readers and the keyboard still reach the input itself, with its label and value.
 */
export function DateField({
  label,
  value,
  labelClassName,
  boxClassName,
  className,
  onClick,
  ...input
}: DateFieldProps) {
  const id = useId();
  const format = useFormat();
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id} className={cn("text-body leading-normal font-semibold", labelClassName)}>
        {label}
      </Label>
      <div
        className={cn(
          "relative flex h-12 items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 text-base whitespace-nowrap text-foreground transition-colors has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/50 md:h-11",
          boxClassName,
        )}
      >
        <span aria-hidden="true" className={cn("truncate", !value && "text-muted-foreground")}>
          {value ? format.date(value) : "–"}
        </span>
        <CalendarDays aria-hidden="true" className="size-4.5 flex-none text-muted-foreground" />
        <input
          id={id}
          type="date"
          value={value}
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          onClick={(event) => {
            onClick?.(event);
            // Chrome opens its picker only from the small icon it draws; this opens it from anywhere.
            try {
              event.currentTarget.showPicker?.();
            } catch {
              // Not allowed here (an older browser or a cross-origin frame): the input still works.
            }
          }}
          {...input}
        />
      </div>
    </div>
  );
}
