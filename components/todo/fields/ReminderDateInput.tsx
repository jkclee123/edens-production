import type { InputHTMLAttributes } from "react";
import { formatReminderDate, inputValueToReminderDate } from "@/lib/types/todos";

type ReminderDateInputProps = Pick<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "aria-label" | "disabled"
> & {
  value: string;
  onChange: (value: string) => void;
  compact?: boolean;
  className?: string;
};

export function ReminderDateInput({
  value,
  onChange,
  compact = false,
  className = "",
  ...props
}: ReminderDateInputProps) {
  const date = formatReminderDate(inputValueToReminderDate(value));
  const field = compact
    ? "min-h-8 rounded px-1 py-1.5"
    : "min-h-11 rounded-lg border border-border bg-surface px-3 py-2.5 text-base";
  // Keep the native picker above the formatted label on touch screens and
  // in narrow table cells. Give keyboard edits room to show the full year.
  const placement = compact
    ? `absolute inset-y-0 right-0 h-full opacity-0
       pointer-fine:focus-visible:z-10 pointer-fine:focus-visible:min-w-36
       pointer-fine:focus-visible:bg-surface pointer-fine:focus-visible:opacity-100
       [&::-webkit-calendar-picker-indicator]:absolute
       [&::-webkit-calendar-picker-indicator]:inset-0
       [&::-webkit-calendar-picker-indicator]:size-full
       [&::-webkit-calendar-picker-indicator]:opacity-0`
    : "pointer-coarse:absolute pointer-coarse:inset-0 pointer-coarse:h-full pointer-coarse:opacity-0";

  return (
    <div
      className={`relative rounded focus-within:outline-2 focus-within:outline-accent has-disabled:opacity-50 ${className}`}
    >
      <input
        {...props}
        type="date"
        value={value}
        onChange={({ currentTarget }) => {
          if (!currentTarget.validity.badInput) onChange(currentTarget.value);
        }}
        className={`block w-full min-w-0 cursor-pointer scheme-dark focus:outline-none disabled:cursor-not-allowed pointer-coarse:text-base ${field} ${placement}`}
      />
      <span
        aria-hidden="true"
        className={`whitespace-nowrap ${compact ? "block" : "hidden pointer-coarse:block"} ${field}`}
      >
        {date ? (compact ? date : `${value.slice(0, 4)}年${date}`) : "設定"}
      </span>
    </div>
  );
}
