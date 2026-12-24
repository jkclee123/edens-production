import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Data, Lesson } from "@/lib/cdf/types";
import { scheduleRows } from "./schedule-data";
import { SchedulePage } from "./schedule";
import { weekDates } from "./view-data";

const week = "2026-12-21";
const holiday = "2026-12-25";
const teachers = ["陳老師", "李老師", "何老師"].map((name, index) => ({
  id: `T${index + 1}`,
  name,
  active: true,
}));
const students = ["林子晴", "黃俊熙", "吳曉彤", "方卓言"].map(
  (name, index) => ({
    id: `S${index + 1}`,
    name,
    grade: "P.4",
    active: true,
  })
);

function saved(
  class_id: string,
  subject: string,
  overrides: Partial<Lesson> = {}
): Lesson {
  const date = overrides.date ?? week;
  return {
    id: `${date}:${class_id}`,
    class_id,
    date,
    subject,
    start: "15:00",
    end: "16:00",
    scheduled_teacher: "T1",
    attendance: { S1: null, S2: null, S3: null, S4: null },
    cancelled: false,
    ...overrides,
  };
}

const data: Data = {
  students,
  teachers,
  timetable: [
    {
      class_id: "C1",
      day: "Fri",
      start: "15:00",
      end: "16:00",
      subject: "固定假日課堂",
      teacher: "T1",
      students: ["S1"],
      from: "2026-12-18",
      until: null,
    },
  ],
  lessons: [
    saved("C2", "較後課堂", { start: "16:30", end: "17:30" }),
    saved("C3", "取消課堂", {
      actual_teacher: "T2",
      cancelled: true,
      date: "2026-12-24",
    }),
    saved("C4", "假日單次課堂", { date: holiday, actual_teacher: "T2" }),
    saved("C5", "老師請假課堂", {
      date: "2026-12-22",
      actual_teacher: "T2",
      attendance: { S1: "老師請假" },
    }),
    saved("C6", "較早課堂"),
    saved("C7", "代課課堂", { actual_teacher: "T2" }),
    saved("C8", "天氣停課課堂", {
      date: "2026-12-23",
      attendance: { S1: "天氣" },
    }),
  ],
  historical_hours: [],
  historical_attendance: [],
};

function render(selectedWeek = week, canEdit = true) {
  return renderToStaticMarkup(
    createElement(SchedulePage, {
      data,
      week: selectedWeek,
      today: week,
      canEdit,
      onWeek() {},
      onDetail() {},
      onEdit() {},
    })
  );
}

test("the weekly schedule groups by effective teacher and keeps chronological lessons and counts", () => {
  const rows = scheduleRows(data, week, "");
  assert.deepEqual(
    rows.map(({ id, active, cancelled }) => [id, active, cancelled]),
    [
      ["T1", 2, 0],
      ["T2", 1, 1],
    ]
  );
  assert.deepEqual(
    [...rows[0].lessonsByDate.keys()],
    [week, "2026-12-22", "2026-12-23"]
  );
  const monday = rows[0].lessonsByDate.get(week)!;
  assert.deepEqual(
    monday.map(({ lesson }) => lesson.subject),
    ["較早課堂", "較後課堂"]
  );
  assert.deepEqual(monday[0].students, ["林子晴", "黃俊熙"]);
  assert.equal(monday[0].moreStudents, 2);
  assert.equal(rows[0].lessonsByDate.get("2026-12-22")?.[0].status, "老師請假");
  assert.equal(rows[0].lessonsByDate.get("2026-12-22")?.[0].substitute, false);
  assert.equal(rows[0].lessonsByDate.get("2026-12-23")?.[0].status, "天氣");
  assert.equal(rows[1].lessonsByDate.get(week)?.[0].substitute, true);
  assert.equal(rows[1].lessonsByDate.get("2026-12-24")?.[0].status, "已取消");
  assert.deepEqual(
    rows[1].lessonsByDate
      .get(holiday)
      ?.map(({ lesson, status }) => [lesson.subject, status]),
    [["假日單次課堂", "假期"]]
  );
  assert.deepEqual(scheduleRows(data, week, "T2"), [rows[1]]);
  assert.deepEqual(scheduleRows(data, week, "T3"), []);
});

test("the desktop grid renders all seven days and the narrow view only groups days with lessons", () => {
  const html = render();
  const tableStart = html.indexOf("<table");
  const tableEnd = html.indexOf("</table>");
  const table = html.slice(tableStart, tableEnd);
  const narrow = html.slice(tableEnd);

  assert.deepEqual(
    [...table.matchAll(/<time datetime="(\d{4}-\d\d-\d\d)"/gi)].map(
      (match) => match[1]
    ),
    weekDates(week)
  );
  assert.deepEqual(
    [...narrow.matchAll(/<time datetime="(\d{4}-\d\d-\d\d)" aria-label/gi)].map(
      (match) => match[1]
    ),
    [week, "2026-12-22", "2026-12-23", week, "2026-12-24", holiday]
  );
  assert.equal([...table.matchAll(/scope="row"/g)].length, 2);
  assert.equal([...narrow.matchAll(/<summary\b/g)].length, 2);
  for (const view of [table, narrow]) {
    assert.match(view, /較早課堂.*較後課堂/);
    assert.match(view, /林子晴、黃俊熙.*\+2/);
    assert.match(view, /李老師.*1 堂.*取消 1 堂/);
    assert.match(view, /聖誕節 · 固定課堂停課/);
    assert.match(view, /假日單次課堂/);
    assert.match(view, /已取消/);
    assert.doesNotMatch(view, /吳曉彤|方卓言|固定假日課堂|何老師/);
  }
});

test("week controls and the start notice render while edit actions stay permission-gated", () => {
  const html = render("2026-12-07", false);
  assert.match(html, /2026年12月7–13日/);
  assert.match(html, /課表由 2026年12月18日 起生效/);
  assert.match(html, /未有課表資料/);
  assert.match(html, /aria-label="選擇日期"/);
  assert.match(html, /aria-label="首個完整課表週"/);
  assert.match(html, /aria-label="上一週"/);
  assert.match(html, /aria-label="下一週"/);
  assert.doesNotMatch(html, /篩選教師|新增單次課堂|新增固定課堂/);
  assert.match(render(), /篩選教師.*新增單次課堂.*新增固定課堂/);
});
