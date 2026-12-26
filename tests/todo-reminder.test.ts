import { describe, expect, test } from "bun:test";
import {
  createTodoSchema,
  DEFAULT_REMINDER_TIME,
  formatReminderDate,
  inputValueToReminderDate,
  isReminderToday,
  reminderDateToInputValue,
} from "@/lib/types/todos";

describe("Todo reminders", () => {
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
