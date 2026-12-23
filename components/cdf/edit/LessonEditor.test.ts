import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Data, Lesson } from "@/lib/cdf/types";
import type { SaveState } from "./EditorForm";
import { LessonEditor } from "./LessonEditor";

const date = "2030-01-14";
const lesson: Lesson = {
  id: `${date}:C001`,
  class_id: "C001",
  date,
  subject: "科學",
  start: "16:00",
  end: "17:00",
  scheduled_teacher: "T001",
  actual_teacher: "T002",
  attendance: { S001: "老師請假", S002: null },
  cancelled: false,
};
const data: Data = {
  students: [
    { id: "S001", name: "學生甲", grade: "F.1", active: true },
    { id: "S002", name: "學生乙", grade: "F.1", active: true },
  ],
  teachers: [
    { id: "T001", name: "老師甲", active: true },
    { id: "T002", name: "老師乙", active: true },
  ],
  timetable: [],
  lessons: [lesson],
  historical_attendance: [],
  historical_hours: [],
};
const state: SaveState = {
  busy: false,
  error: "",
  onClose() {},
  clearError() {},
  submit() {},
};

function render(value?: Lesson) {
  return renderToStaticMarkup(
    createElement(LessonEditor, { data, value, date, state })
  );
}

test("editing shows the lesson summary and attendance with secondary sections closed", () => {
  const html = render(lesson);
  const summary = html.match(/<summary[^>]*>(.*?)<\/summary>/)?.[1];
  assert.match(summary ?? "", /科學.*2030年1月14日.*16:00–17:00.*老師乙.*代課/);
  assert.doesNotMatch(html, /<details\b[^>]*\bopen=/);
  assert.match(html, /aria-label="全班點名"/);
  assert.match(html, /aria-label="學生甲（F\.1）的出席狀態"/);
  assert.match(html, /有代課老師時，請按學生實際出席情況點名。/);
  assert.doesNotMatch(html, />套用</);
});

test("creating a lesson shows required fields and opens the roster picker", () => {
  const html = render();
  const firstDisclosure = html.indexOf("<details");
  assert.ok(firstDisclosure > 0);
  const primaryFields = html.slice(0, firstDisclosure);
  for (const label of [
    "上課日期",
    "科目／課堂名稱",
    "開始時間",
    "結束時間",
    "原定教師",
  ]) {
    assert.ok(primaryFields.includes(`>${label}</label>`));
  }
  assert.match(
    html.slice(firstDisclosure),
    /^<details\b[^>]*\bopen=""[^>]*>.*編輯學生名單/
  );
});
