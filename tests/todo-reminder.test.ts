import { describe, expect, mock, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DatePicker } from "@/components/todo/fields/DatePicker";
import {
  createTodoSchema,
  DEFAULT_REMINDER_TIME,
  formatReminderDate,
  inputValueToReminderDate,
  isReminderToday,
  reminderDateToInputValue,
} from "@/lib/types/todos";

describe("Todo reminders", () => {
  test("renders a native, date-only reminder field and one clear action", () => {
    const props = {
      value: inputValueToReminderDate("2026-12-26"),
      time: "11:45",
      onChange: () => {},
    };
    const html = renderToStaticMarkup(createElement(DatePicker, props));
    expect(html).toContain('type="date"');
    expect(html).toContain('value="2026-12-26"');
    expect(html).toContain('aria-label="編輯提醒日期"');
    expect(html).toContain("12月26日");
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(html).toContain(">清除</button>");
    expect(html).not.toContain("11:45");
    expect(html).not.toContain('type="time"');
    expect(html).not.toContain("<dialog");

    const empty = renderToStaticMarkup(
      createElement(DatePicker, { ...props, value: undefined })
    );
    expect(empty).toContain('aria-label="設定提醒日期"');
    expect(empty).not.toContain("<button");
  });

  test("preserves a saved time, defaults a new time, and clears the date", () => {
    const value = inputValueToReminderDate("2026-12-26");
    const time = "11:45";
    const onChange = mock<Parameters<typeof DatePicker>[0]["onChange"]>();
    const [existingInput, clear] = DatePicker({ value, time, onChange })
      .props.children;
    existingInput.props.onChange("2026-12-27");
    clear.props.onClick();

    const [emptyInput] = DatePicker({ value: undefined, time, onChange })
      .props.children;
    emptyInput.props.onChange("2026-12-27");

    const reminderDate = Date.parse("2026-12-27T15:59:59.999Z");
    expect(onChange.mock.calls).toEqual([
      [{ reminderDate, reminderTime: time }],
      [{ reminderDate: null }],
      [{ reminderDate, reminderTime: DEFAULT_REMINDER_TIME }],
    ]);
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
