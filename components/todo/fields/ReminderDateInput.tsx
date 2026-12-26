import type { InputHTMLAttributes } from "react";
import {
  dateTimeInputValueToReminder,
  formatReminderDate,
} from "@/lib/types/todos";

type ReminderDateInputProps = Pick<
  InputHTMLAttributes<HTMLInputElement>,
  "id" | "aria-label" | "disabled" | "onFocus" | "onBlur"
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
  const reminder = dateTimeInputValueToReminder(value);
  const date = formatReminderDate(reminder?.reminderDate);
  const field = compact
    ? "min-h-8 rounded px-1 py-1.5"
    : "min-h-11 rounded-lg border border-border bg-surface px-3 py-2.5 text-base";
  // Overlay the native control everywhere, with room for its keyboard editor.
  const placement = `absolute inset-y-0 right-0 h-full opacity-0
       pointer-fine:focus-visible:z-10 pointer-fine:focus-visible:bg-surface
       pointer-fine:focus-visible:opacity-100
       [&:not(:focus-visible)::-webkit-calendar-picker-indicator]:absolute
       [&:not(:focus-visible)::-webkit-calendar-picker-indicator]:inset-0
       [&:not(:focus-visible)::-webkit-calendar-picker-indicator]:size-full
       ${compact ? "pointer-fine:focus-visible:min-w-56" : ""}`;

  return (
    <div
      className={`relative rounded focus-within:outline-2 focus-within:outline-accent has-disabled:opacity-50 ${className}`}
    >
      <input
        {...props}
        type="datetime-local"
        step={60}
        value={value}
        onChange={({ currentTarget }) => {
          if (!currentTarget.validity.badInput) onChange(currentTarget.value);
        }}
        className={`block w-full min-w-0 cursor-pointer scheme-dark focus:outline-none disabled:cursor-not-allowed pointer-coarse:text-base ${field} ${placement}`}
      />
      <span
        aria-hidden="true"
        className={`block whitespace-nowrap ${field}`}
      >
        {reminder ? (
          <>
            <span className={compact ? "block" : undefined}>
              {compact ? date : `${value.slice(0, 4)}年${date}`}
            </span>{" "}
            <span className="tabular-nums">{reminder.reminderTime}</span>
          </>
        ) : (
          "設定"
        )}
      </span>
    </div>
  );
}
