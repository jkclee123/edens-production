import { useRef, useState } from "react";
import {
  dateTimeInputValueToReminder,
  reminderToDateTimeInputValue,
} from "@/lib/types/todos";
import { ReminderDateInput } from "./ReminderDateInput";

type ReminderUpdate =
  { reminderDate: number; reminderTime: string } | { reminderDate: null };

interface DatePickerProps {
  value: number | undefined;
  time: string | undefined;
  onChange: (update: ReminderUpdate) => Promise<void>;
  onFocusChange: (focused: boolean) => void;
  isToday?: boolean;
  disabled?: boolean;
}

export function DatePicker({
  value,
  time,
  onChange,
  onFocusChange,
  isToday,
  disabled,
}: DatePickerProps) {
  const [draft, setDraft] = useState<string>();
  const pendingSave = useRef(Promise.resolve());
  const dateTime = draft ?? reminderToDateTimeInputValue(value, time);

  const updateReminder = (nextValue: string) => {
    if (disabled || nextValue === dateTime) return;
    const update = nextValue
      ? dateTimeInputValueToReminder(nextValue)
      : { reminderDate: null };
    if (!update) return;

    // The native picker can emit several changes before the user closes it.
    setDraft(nextValue);
    const save = () => onChange(update);
    const queued = pendingSave.current.then(save, save);
    pendingSave.current = queued;
    const finish = () => {
      if (pendingSave.current === queued) setDraft(undefined);
    };
    void queued.then(finish, finish);
  };

  return (
    <ReminderDateInput
      value={dateTime}
      onChange={updateReminder}
      onFocus={() => onFocusChange(true)}
      onBlur={() => onFocusChange(false)}
      disabled={disabled}
      aria-label={dateTime ? "編輯提醒（香港時間）" : "設定提醒（香港時間）"}
      compact
      className={`text-xs ${
        isToday
          ? "bg-warning/20 font-bold text-warning"
          : dateTime
            ? "text-foreground/80"
            : "text-text-muted"
      }`}
    />
  );
}
