import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Data } from "@/lib/cdf/types";
import { AttendancePage, HoursPage } from "./attendance-hours";
import { ProfilesPage } from "./profiles";
import { SchedulePage } from "./schedule";

const data: Data = {
  students: [{ id: "S1", name: "Student One", grade: "F.1", active: true }],
  teachers: [{ id: "T1", name: "Teacher One", active: true }],
  timetable: [],
  lessons: [
    {
      id: "2026-10-05:C1",
      date: "2026-10-05",
      class_id: "C1",
      start: "09:00",
      end: "10:00",
      subject: "Piano",
      scheduled_teacher: "T1",
      attendance: { S1: "出席" },
      cancelled: false,
    },
  ],
  historical_attendance: [],
  historical_hours: [],
};

const props = {
  data,
  canEdit: false,
  today: "2026-10-05",
  week: "2026-10-05",
  month: "2026-10",
  onWeek() {},
  onMonth() {},
  onDetail() {},
  onEdit() {},
};

test("assigned viewers see scoped records without all-teacher controls", () => {
  const schedule = renderToStaticMarkup(createElement(SchedulePage, props));
  assert.match(schedule, /Piano/);
  assert.doesNotMatch(schedule, /所有教師|全部教師|全體教師|新增固定課堂/);

  const attendance = renderToStaticMarkup(createElement(AttendancePage, props));
  assert.match(attendance, /Student One/);
  assert.match(attendance, /出席/);
  assert.doesNotMatch(attendance, /所有教師|全部教師|全體教師|點名/);

  const hours = renderToStaticMarkup(createElement(HoursPage, props));
  assert.match(hours, /Teacher One/);
  assert.doesNotMatch(hours, /搜尋教師|全體教師/);
});

test("profile links resolve against the viewer's scoped directory", () => {
  const teacher = renderToStaticMarkup(
    createElement(ProfilesPage, {
      ...props,
      kind: "teachers",
      personId: "T1",
    })
  );
  assert.match(teacher, /<h2[^>]*>Teacher One<\/h2>/);
  assert.doesNotMatch(teacher, /搜尋教師|編輯教師|新增教師/);

  for (const [kind, personId] of [
    ["teachers", "T2"],
    ["students", "S2"],
  ] as const) {
    const missing = renderToStaticMarkup(
      createElement(ProfilesPage, {
        ...props,
        kind,
        personId,
      })
    );
    assert.match(missing, /名單中沒有顯示這位/);
    assert.doesNotMatch(missing, /<article|Piano/);
  }
});
