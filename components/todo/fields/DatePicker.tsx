import { useId, useRef, useState } from "react";
import { Button, Input } from "@/components/ui";
import {
  DEFAULT_REMINDER_TIME,
  formatReminderDate,
  inputValueToReminderDate,
  reminderDateToInputValue,
} from "@/lib/types/todos";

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
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [draftDate, setDraftDate] = useState("");
  const [draftTime, setDraftTime] = useState(DEFAULT_REMINDER_TIME);
  const hasDate = value !== undefined;
  const dateLabel = formatReminderDate(value);
  const timeLabel = time ?? DEFAULT_REMINDER_TIME;
  const draftTimestamp = inputValueToReminderDate(draftDate);

  const openEditor = () => {
    setDraftDate(reminderDateToInputValue(value));
    setDraftTime(hasDate ? timeLabel : DEFAULT_REMINDER_TIME);
    dialogRef.current?.showModal();
  };

  const saveReminder = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (draftTimestamp === undefined || !draftTime || disabled) return;
    dialogRef.current?.close();
    onChange({ reminderDate: draftTimestamp, reminderTime: draftTime });
  };

  const clearReminder = () => {
    dialogRef.current?.close();
    if (hasDate) onChange({ reminderDate: null });
  };

  return (
    <div className="inline-flex items-center">
      <button
        type="button"
        onClick={openEditor}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-label={
          hasDate ? `編輯提醒：${dateLabel} ${timeLabel}` : "設定提醒"
        }
        className={`min-h-8 rounded px-1 py-1 text-left text-xs transition-colors hover:bg-surface-elevated/50 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${
          isToday
            ? "bg-warning/20 font-bold text-warning"
            : hasDate
              ? "text-foreground/80"
              : "text-text-muted"
        }`}
      >
        {hasDate ? (
          <>
            <span className="block whitespace-nowrap">{dateLabel}</span>
            <span className="block tabular-nums">{timeLabel}</span>
          </>
        ) : (
          "設定"
        )}
      </button>
      {hasDate && (
        <button
          type="button"
          onClick={clearReminder}
          disabled={disabled}
          className="flex h-8 w-6 items-center justify-center rounded text-sm text-text-muted transition-colors hover:text-error focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
          title="清除提醒"
          aria-label="清除提醒"
        >
          ✕
        </button>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="m-auto w-[calc(100%_-_2rem)] max-w-xs rounded-xl border border-border bg-surface p-4 text-foreground shadow-xl backdrop:bg-background/80"
      >
        {/* Give showModal a focus target before the date input so iOS doesn't open its picker. */}
        <h2
          id={titleId}
          tabIndex={-1}
          className="mb-3 text-base font-semibold outline-none"
        >
          編輯提醒
        </h2>
        <form onSubmit={saveReminder} className="space-y-3">
          <Input
            label="提醒日期"
            type="date"
            value={draftDate}
            onChange={(event) => setDraftDate(event.target.value)}
            disabled={disabled}
            required
            className="min-h-11 min-w-0 max-w-full scheme-dark max-sm:appearance-none max-sm:text-base"
          />
          {draftDate && (
            <Input
              label="提醒時間（香港時間）"
              type="time"
              step={60}
              value={draftTime}
              onChange={(event) => setDraftTime(event.target.value)}
              disabled={disabled}
              required
              className="min-h-11 min-w-0 max-w-full scheme-dark max-sm:appearance-none max-sm:text-base"
            />
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {(hasDate || draftDate) && (
              <button
                type="button"
                className="mr-auto min-h-11 rounded-lg px-2 text-sm font-medium text-red-400 hover:bg-error/10"
                disabled={disabled}
                onClick={clearReminder}
              >
                清除提醒
              </button>
            )}
            <Button
              type="button"
              variant="ghost"
              onClick={() => dialogRef.current?.close()}
            >
              取消
            </Button>
            <Button
              type="submit"
              disabled={disabled || draftTimestamp === undefined || !draftTime}
            >
              儲存
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
