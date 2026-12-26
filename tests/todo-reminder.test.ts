import { describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TodoCreateForm } from "@/components/todo/TodoCreateForm";
import { DatePicker } from "@/components/todo/fields/DatePicker";
import { ReminderDateInput } from "@/components/todo/fields/ReminderDateInput";
import {
  createTodoSchema,
  dateTimeInputValueToReminder,
  DEFAULT_REMINDER_TIME,
  formatReminderDate,
  inputValueToReminderDate,
  isReminderToday,
  reminderDateToInputValue,
  reminderToDateTimeInputValue,
} from "@/lib/types/todos";

describe("Todo reminders", () => {
  test("shows a clear cross only for a set reminder in the table", () => {
    const props = {
      value: inputValueToReminderDate("2026-12-26"),
      time: "00:00",
      onChange: async () => {},
      onFocusChange: () => {},
    };
    const html = renderToStaticMarkup(createElement(DatePicker, props));
    expect(html.match(/<input\b/g)).toHaveLength(1);
    expect(html).toContain('type="datetime-local"');
    expect(html).toContain('step="60"');
    expect(html).toContain('value="2026-12-26T00:00"');
    expect(html).toContain('aria-label="編輯提醒"');
    expect(html).toContain("12月26日</span>");
    expect(html).toContain(">00:00</span>");
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(html).toContain('aria-label="清除提醒"');
    expect(html).toContain(">✕</button>");
    expect(html).not.toContain("香港時間");
    expect(html).not.toContain("<dialog");

    const empty = renderToStaticMarkup(
      createElement(DatePicker, { ...props, value: undefined })
    );
    expect(empty).toContain('aria-label="設定提醒"');
    expect(empty).toContain('value=""');
    expect(empty).not.toContain("<button");

    const disabled = renderToStaticMarkup(
      createElement(DatePicker, { ...props, disabled: true })
    );
    expect(disabled).toMatch(/<input\b[^>]*\bdisabled=""/);
    expect(disabled).toMatch(/<button\b[^>]*\bdisabled=""/);
  });

  test("renders the new task form inline with the combined picker", () => {
    const html = renderToStaticMarkup(
      createElement(QueryClientProvider, {
        client: new QueryClient(),
        children: createElement(TodoCreateForm, {
          nameRef: null,
          onClose: () => {},
        }),
      })
    );
    expect(html).toContain('<form aria-label="新增任務"');
    expect(html).not.toMatch(/<dialog|role="dialog"|aria-modal/);
    expect(html).toContain('type="datetime-local"');
    expect(html).toContain("建立任務");
  });

  test("shows the full date and time in the creation field", () => {
    const html = renderToStaticMarkup(
      createElement(ReminderDateInput, {
        id: "reminder",
        value: "2026-12-26T23:59",
        onChange: () => {},
      })
    );
    expect(html).toContain('id="reminder"');
    expect(html).toContain('type="datetime-local"');
    expect(html).toContain("2026年12月26日</span>");
    expect(html).toContain(">23:59</span>");
  });

  test("ignores incomplete native input and forwards valid edits and clears", () => {
    const onChange = mock<(value: string) => void>();
    const [input] = ReminderDateInput({ value: "", onChange }).props.children;
    const change = (value: string, badInput = false) =>
      input.props.onChange({ currentTarget: { value, validity: { badInput } } });

    change("", true);
    change("2026-12-26T00:00");
    change("2026-12-27T00:00");
    change("2026-12-27T11:45");
    change("");

    expect(onChange.mock.calls).toEqual([
      ["2026-12-26T00:00"],
      ["2026-12-27T00:00"],
      ["2026-12-27T11:45"],
      [""],
    ]);
  });

  test("round-trips Hong Kong dates and times independently", () => {
    const date = Date.parse("2026-12-26T15:59:59.999Z");
    expect(reminderToDateTimeInputValue(undefined, "11:45")).toBe("");
    expect(reminderToDateTimeInputValue(date)).toBe("2026-12-26T07:00");
    expect(reminderToDateTimeInputValue(date, "00:00")).toBe("2026-12-26T00:00");
    expect(dateTimeInputValueToReminder("2026-12-26T00:00")).toEqual({
      reminderDate: date,
      reminderTime: "00:00",
    });
    expect(dateTimeInputValueToReminder("2026-12-26T11:45")).toEqual({
      reminderDate: date,
      reminderTime: "11:45",
    });
    expect(dateTimeInputValueToReminder("2026-12-27T11:45")).toEqual({
      reminderDate: Date.parse("2026-12-27T15:59:59.999Z"),
      reminderTime: "11:45",
    });
    for (const value of [
      "",
      "2026-12-26",
      "2026-02-30T11:45",
      "2026-12-26 11:45",
      "2026-12-26T24:00",
      "2026-12-26T11:45:00",
      "2026-12-26T11:45Z",
    ]) {
      expect(dateTimeInputValueToReminder(value)).toBeUndefined();
    }
  });

  test("uses the Hong Kong day for date input and display", () => {
    const startOfDay = Date.parse("2026-12-25T16:00:00.000Z");
    const endOfDay = Date.parse("2026-12-26T15:59:59.999Z");
    expect(inputValueToReminderDate("2026-12-26")).toBe(endOfDay);
    expect(reminderDateToInputValue(startOfDay)).toBe("2026-12-26");
    expect(reminderDateToInputValue(endOfDay)).toBe("2026-12-26");
    expect(formatReminderDate(startOfDay)).toBe("12月26日");
    expect(inputValueToReminderDate("2026-02-30")).toBeUndefined();
    expect(inputValueToReminderDate("")).toBeUndefined();
  });

  test("keeps summer reminders on the same Hong Kong day", () => {
    expect(inputValueToReminderDate("2027-08-01")).toBe(
      Date.parse("2027-08-01T15:59:59.999Z")
    );
  });

  test("highlights today only within the Hong Kong day", () => {
    const timestamp = inputValueToReminderDate("2026-12-26");
    expect(
      isReminderToday(timestamp, Date.parse("2026-12-25T15:59:59.999Z"))
    ).toBe(false);
    expect(
      isReminderToday(timestamp, Date.parse("2026-12-25T16:00:00.000Z"))
    ).toBe(true);
    expect(
      isReminderToday(timestamp, Date.parse("2026-12-26T15:59:59.999Z"))
    ).toBe(true);
    expect(
      isReminderToday(timestamp, Date.parse("2026-12-26T16:00:00.000Z"))
    ).toBe(false);
    expect(isReminderToday(undefined)).toBe(false);
  });

  test("accepts optional time with minute precision", () => {
    const input = {
      name: "試驗",
      reminderDate: inputValueToReminderDate("2026-12-26"),
    };
    expect(DEFAULT_REMINDER_TIME).toBe("07:00");
    expect(createTodoSchema.parse(input).reminderTime).toBeUndefined();
    for (const reminderTime of ["00:00", "07:01", "23:59"]) {
      expect(
        createTodoSchema.parse({ ...input, reminderTime }).reminderTime
      ).toBe(reminderTime);
    }
    for (const reminderTime of ["7:00", "12:60", "24:00", "07:00:00"]) {
      expect(
        createTodoSchema.safeParse({ ...input, reminderTime }).success
      ).toBe(false);
    }
    expect(
      createTodoSchema.safeParse({ name: input.name, reminderTime: "07:00" })
        .success
    ).toBe(false);
  });
});
