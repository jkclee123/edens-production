import {
  DEFAULT_REMINDER_TIME,
  inputValueToReminderDate,
  reminderDateToInputValue,
} from "@/lib/types/todos";
import { ReminderDateInput } from "./ReminderDateInput";

type ReminderUpdate =
  { reminderDate: number; reminderTime: string } | { reminderDate: null };

interface DatePickerProps {
  value: number | undefined;
  time: string | undefined;
  onChange: (update: ReminderUpdate) => void;
  isToday?: boolean;
  disabled?: boolean;
}

export function DatePicker({
  value,
  time,
  onChange,
  isToday,
  disabled,
}: DatePickerProps) {
  const date = reminderDateToInputValue(value);
  const hasDate = value !== undefined;

  const updateReminder = (nextDate: string) => {
    if (disabled || nextDate === date) return;
    if (!nextDate) {
      onChange({ reminderDate: null });
      return;
    }

    const reminderDate = inputValueToReminderDate(nextDate);
    if (reminderDate === undefined) return;
    onChange({
      reminderDate,
      reminderTime: (hasDate ? time : undefined) ?? DEFAULT_REMINDER_TIME,
    });
  };

  return (
    <div>
      <ReminderDateInput
        value={date}
        onChange={updateReminder}
        disabled={disabled}
        aria-label={hasDate ? "編輯提醒日期" : "設定提醒日期"}
        compact
        className={`text-xs ${
          isToday
            ? "bg-warning/20 font-bold text-warning"
            : hasDate
              ? "text-foreground/80"
              : "text-text-muted"
        }`}
      />
      {hasDate && (
        <button
          type="button"
          onClick={() => updateReminder("")}
          disabled={disabled}
          className="rounded px-1 py-1 text-xs text-red-400 hover:bg-error/10 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
        >
          清除
        </button>
      )}
    </div>
  );
}
