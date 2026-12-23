import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { lessons, totals } from "@/lib/cdf/engine";
import type { Data, Lesson, Slot } from "@/lib/cdf/types";
import { AttendancePage } from "./attendance-hours";
import { ProfilesPage } from "./profiles";
import {
  attendanceIndex,
  attendanceTeacher,
  creditedLessons,
  displayLessonNotes,
  displaySaveError,
  monthDates,
  recurringSlot,
  scheduleTeacher,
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

test("legacy transfer notes display names without changing user-written notes", () => {
  const notes = [
    "自訂備註：S001、T006 及 C004",
    "學生 S001 單次調往 17:00 數學（C004）。",
    "學生 S003 單次由 16:00 英語（C001）調入。",
  ].join("\n");
  assert.equal(
    displayLessonNotes(notes, fixture),
    [
      "自訂備註：S001、T006 及 C004",
      "學生 Example Student 單次調往 17:00 數學。",
      "學生 未知學生 單次由 16:00 英語調入。",
    ].join("\n")
  );
});

test("time clashes identify people by name and omit class codes", () => {
  const data = {
    ...fixture,
    students: [{ ...fixture.students[0], name: "小明" }],
    teachers: [{ id: "T006", name: "陳老師", active: true }],
  };
  assert.equal(
    displaySaveError(
      data,
      "2030-01-07 課堂 C001 和 C002 時間重疊，請檢查教師 T006, 學生 S001 的安排。"
    ),
    "2030-01-07 課堂時間重疊，請檢查陳老師、小明的安排。"
  );
  assert.equal(
    displaySaveError(
      data,
      "課堂 C001 和 C002 時間重疊，請檢查學生 S003 的安排。"
    ),
    "課堂時間重疊，請檢查學生的安排。"
  );
  assert.equal(displaySaveError(data, "請檢查日期。"), "請檢查日期。");
});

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

test("the timetable uses the substitute unless the teacher is on leave", () => {
  const lesson = saved(slot, { actual_teacher: second.teacher });
  assert.equal(scheduleTeacher(lesson).teacherId, second.teacher);
  assert.equal(
    scheduleTeacher({ ...lesson, attendance: { S001: "老師請假" } }).teacherId,
    slot.teacher
  );
  assert.equal(
    scheduleTeacher(saved(slot, { actual_teacher: null })).teacherId,
    slot.teacher
  );
});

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

test("teacher filtering removes unrelated lessons, empty students and unmarked dates", () => {
  const entries = [
    saved(slot, { actual_teacher: "T003" }),
    saved(second, { attendance: { S001: "出席", S002: "出席" } }),
    saved(slot, {
      date: dates[1],
      actual_teacher: "T003",
      attendance: { S001: null },
    }),
    saved(second, { date: dates[1] }),
  ];
  const filtered = attendanceIndex(fixture, dates, entries, "T003");
  assert.deepEqual([...filtered.keys()], ["S001"]);
  assert.deepEqual([...filtered.get("S001")!.keys()], [date]);
  assert.deepEqual(filtered.get("S001")!.get(date), [
    { lesson: entries[0], status: "出席" },
  ]);
  assert.equal(attendanceIndex(fixture, dates, entries, slot.teacher).size, 0);
  assert.equal(attendanceIndex(fixture, dates, entries).size, 2);
});

test("omits daily marks without creating attendance for unmarked lessons", () => {
  const data = {
    ...fixture,
    historical_attendance: [{ date, attendance: { S001: "缺席" } }],
  };
  assert.equal(index(data), undefined);
  assert.equal(index({ ...data, timetable: [] }), undefined);
  assert.deepEqual(totals(data, "2030-01"), []);
});

test("shows only the timed lesson when a current student also has a daily mark", () => {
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
  assert.match(html, /aria-label="篩選教師"/);
  assert.match(html, /全部教師/);
  assert.doesNotMatch(html, /搜尋學生|Former Student/);
  assert.match(html, /16:00–17:00 學生請假/);
  assert.doesNotMatch(html, /全日紀錄|舊紀錄（按日）/);
  assert.equal(index(data)?.get(date)?.length, 1);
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
  const filtered = attendanceIndex(
    data,
    dates,
    lessons(data, dates[0], dates[1]),
    slot.teacher
  );
  assert.deepEqual(filtered.get("S001")?.get(date), [items![0]]);
  assert.equal(
    attendanceTeacher(items![0], (id) => id ?? ""),
    slot.teacher
  );
  const ambiguous = index({
    ...data,
    timetable: [slot, { ...second, teacher: slot.teacher }],
  })?.get(date);
  assert.equal(ambiguous, undefined);
});

test("does not overlay historical teacher absence on substituted or taught lessons", () => {
  const data: Data = {
    ...fixture,
    historical_attendance: [
      {
        date,
        attendance: { S001: "老師請假" },
        absent_teachers: { S001: slot.teacher },
      },
    ],
  };
  const unmarked = { S001: null };
  const conflicting = [
    saved(slot, { actual_teacher: "T003", attendance: unmarked }),
    saved(slot, { attendance: { ...unmarked, S002: "出席" } }),
    saved(slot, { attendance: { ...unmarked, S002: "缺席" } }),
  ];
  for (const lesson of conflicting) {
    assert.equal(index({ ...data, lessons: [lesson] }), undefined);
  }
});

test("an explicit missing profile does not display the first editable result", () => {
  const props = {
    data: fixture,
    kind: "students" as const,
    month: "2030-01",
    today: date,
    canEdit: true,
    onMonth() {},
    onEdit() {},
    onDetail() {},
  };
  const missing = renderToStaticMarkup(
    createElement(ProfilesPage, { ...props, personId: "S999" })
  );
  assert.match(missing, /Example Student/);
  assert.doesNotMatch(missing, /aria-current|編輯學生/);
  const list = renderToStaticMarkup(createElement(ProfilesPage, props));
  assert.match(list, /aria-current="true"/);
  assert.match(list, /編輯學生/);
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
