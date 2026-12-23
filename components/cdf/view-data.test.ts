import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { lessons, totals } from "@/lib/cdf/engine";
import type { Data, Lesson, Slot } from "@/lib/cdf/types";
import { AttendancePage } from "./attendance-hours";
import {
  attendanceIndex,
  attendanceTeacher,
  creditedLessons,
  monthDates,
  recurringSlot,
} from "./view-data";

const date = "2030-01-07";
const slot: Slot = {
  class_id: "C001",
  day: "Mon",
  start: "16:00",
  end: "17:00",
  subject: "Example",
  teacher: "T001",
  students: ["S001"],
  from: date,
  until: null,
};
const second: Slot = {
  ...slot,
  class_id: "C002",
  start: "17:00",
  end: "18:00",
  teacher: "T002",
};
const fixture: Data = {
  students: [
    { id: "S001", name: "Example Student", active: true, grade: "F.2" },
  ],
  teachers: [],
  timetable: [slot, second],
  lessons: [],
  historical_hours: [],
  historical_attendance: [],
};

function saved(value: Slot, overrides: Partial<Lesson> = {}): Lesson {
  return {
    date,
    id: `${date}:${value.class_id}`,
    class_id: value.class_id,
    subject: value.subject,
    start: value.start,
    end: value.end,
    scheduled_teacher: value.teacher,
    actual_teacher: value.teacher,
    attendance: { S001: "出席" },
    cancelled: false,
    ...overrides,
  };
}

const dates = [date, "2030-01-14"];
function index(data: Data) {
  return attendanceIndex(data, dates, lessons(data, dates[0], dates[1])).get(
    "S001"
  );
}

test("marks an unrecorded sibling pending while leaving wholly unmarked days blank", () => {
  const data = { ...fixture, lessons: [saved(slot)] };
  assert.deepEqual(
    index(data)
      ?.get(date)
      ?.map((item) => item.status),
    ["出席", "待記錄"]
  );
  assert.equal(index(data)?.has(dates[1]), false);
});

test("keeps ambiguous historical attendance distinct from unconfirmed lessons", () => {
  const data = {
    ...fixture,
    historical_attendance: [{ date, attendance: { S001: "缺席" } }],
  };
  const items = index(data)?.get(date);
  assert.deepEqual(
    items?.map((item) => item.status),
    ["未核實", "未核實", "缺席"]
  );
  assert.equal(items?.[2].lesson, undefined);
  assert.deepEqual(totals(data, "2030-01"), []);
});

test("shows current students and distinguishes a daily mark from a matching lesson mark", () => {
  const data: Data = {
    ...fixture,
    students: [
      ...fixture.students,
      { id: "S002", name: "Former Student", grade: "F.2", active: false },
    ],
    timetable: [slot],
    lessons: [saved(slot, { attendance: { S001: "學生請假" } })],
    historical_attendance: [{ date, attendance: { S001: "學生請假" } }],
  };
  const html = renderToStaticMarkup(
    createElement(AttendancePage, {
      data,
      month: "2030-01",
      today: date,
      canEdit: true,
      onMonth() {},
      onDetail() {},
    })
  );
  assert.match(html, /選擇月份/);
  assert.match(html, /點名/);
  assert.doesNotMatch(html, /<select|搜尋學生|Former Student/);
  assert.match(html, /16:00–17:00 學生請假.*舊紀錄（按日） 學生請假/);
  assert.deepEqual(
    totals(data, "2030-01"),
    totals({ ...data, historical_attendance: [] }, "2030-01")
  );
});

test("links a historical teacher absence only to a unique unmarked lesson", () => {
  const mark = {
    date,
    attendance: { S001: "老師請假" },
    absent_teachers: { S001: slot.teacher },
  };
  const data = { ...fixture, historical_attendance: [mark] };
  const items = index(data)?.get(date);
  assert.deepEqual(
    items?.map((item) => item.status),
    ["老師請假", "待記錄"]
  );
  assert.equal(items?.[0].historical, true);
  assert.equal(
    attendanceTeacher(items![0], (id) => id ?? ""),
    slot.teacher
  );
  const ambiguous = index({
    ...data,
    timetable: [slot, { ...second, teacher: slot.teacher }],
  })?.get(date);
  assert.deepEqual(
    ambiguous?.map((item) => item.status),
    ["未核實", "未核實", "老師請假"]
  );
  assert.equal(ambiguous?.[2].lesson, undefined);
});

test("keeps zero-hour rows in monthly totals and credits only the actual teacher in history", () => {
  const data = {
    ...fixture,
    lessons: [
      saved(slot, { attendance: { S001: "學生請假" } }),
      saved(second, {
        actual_teacher: slot.teacher,
        attendance: { S001: "缺席" },
      }),
      saved(
        { ...second, class_id: "C003" },
        { attendance: { S001: "老師請假" } }
      ),
    ],
  } satisfies Data;
  assert.deepEqual(
    creditedLessons(data, "2030-01", slot.teacher).map(
      (lesson) => lesson.class_id
    ),
    [second.class_id]
  );
  assert.deepEqual(creditedLessons(data, "2030-01", second.teacher), []);
  assert.deepEqual(
    totals(data, "2030-01").map((row) => [row.teacher_id, row.hours]),
    [
      ["T001", 1],
      ["T002", 0],
    ]
  );
});

test("finds the displayed lesson's effective slot version and handles calendar bounds", () => {
  const prior = { ...slot, from: "2029-12-31", until: "2030-01-06" };
  const data = { ...fixture, timetable: [prior, slot] };
  assert.equal(recurringSlot(data, saved(slot)), slot);
  assert.equal(
    recurringSlot(data, saved(slot, { date: "2030-01-08" })),
    undefined
  );
  assert.equal(monthDates("2032-02").length, 29);
  assert.equal(monthDates("9999-12").at(-1), "9999-12-31");
});
