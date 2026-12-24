import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Data } from "@/lib/cdf/types";
import { AttendancePage, HoursPage } from "./attendance-hours";
import { DetailDialog } from "./details";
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
  assert.match(attendance, /Teacher One/);
  assert.doesNotMatch(attendance, /09:00|10:00/);
  assert.match(attendance, /> 點名<\/button>/);
  assert.doesNotMatch(attendance, /所有教師|全部教師|全體教師/);

  const hours = renderToStaticMarkup(createElement(HoursPage, props));
  assert.match(hours, /Teacher One/);
  assert.doesNotMatch(hours, /搜尋教師|全體教師/);
});

test("weekly attendance omits blank rows and distinguishes an unmarked week from an empty roster", () => {
  const students = [
    ...data.students,
    { id: "S2", name: "Student Two", grade: "F.2", active: true },
  ];
  const render = (week: string) =>
    renderToStaticMarkup(
      createElement(AttendancePage, {
        ...props,
        week,
        data: {
          ...data,
          students,
          lessons: [{ ...data.lessons[0], attendance: { S1: "出席", S2: null } }],
        },
      })
    );

  const marked = render(props.week);
  assert.match(marked, /Student One/);
  assert.doesNotMatch(marked, /Student Two/);
  assert.match(marked, /顯示 1 位學生 · 1 個日期/);
  assert.match(render("2026-10-12"), /本週沒有已記錄的出席資料/);
});

test("unassigned viewers cannot open attendance marking", () => {
  const attendance = renderToStaticMarkup(
    createElement(AttendancePage, {
      ...props,
      data: { ...data, teachers: [] },
    })
  );
  assert.doesNotMatch(attendance, /點名/);
});

test("assigned teachers can mark their saved and planned lessons from the selected date", () => {
  const date = "2026-12-07";
  const saved = { ...data.lessons[0], id: `${date}:C1`, date };
  const day = renderToStaticMarkup(
    createElement(DetailDialog, {
      data: {
        ...data,
        lessons: [
          saved,
          { ...saved, id: `${date}:C2`, subject: "Cancelled", cancelled: true },
          {
            ...saved,
            id: `${date}:C3`,
            subject: "Other",
            scheduled_teacher: "T2",
          },
        ],
        timetable: [
          {
            class_id: "C4",
            day: "Mon",
            start: "11:00",
            end: "12:00",
            subject: "Planned",
            teacher: "T1",
            students: ["S1"],
            from: date,
            until: null,
          },
        ],
      },
      target: { kind: "day", date },
      onClose() {},
      attendance: {
        revision: "viewer:T1:12",
        async onSave() {},
        onLesson() {},
      },
    })
  );
  assert.match(day, /點名日期.*type="date"[^>]+value="2026-12-07"/);
  assert.match(day, /Planned/);
  assert.match(day, /Cancelled/);
  assert.equal(day.match(/儲存出席紀錄/g)?.length, 2);
  for (const status of ["假期", "天氣"]) {
    assert.equal(day.match(new RegExp(`value="${status}"`, "g"))?.length, 4);
  }
  assert.doesNotMatch(
    day,
    /Other|編輯課堂|編輯固定課堂|調班|課堂備註|新增學生/
  );
});

test("assigned teachers can mark attendance from a lesson or open it from an attendance cell", () => {
  const date = "2026-12-07";
  const lesson = {
    ...data.lessons[0],
    id: `${date}:C1`,
    date,
    isSubstitute: true,
  };
  const dialog = {
    data,
    onClose() {},
    attendance: { revision: "viewer:T1:12", async onSave() {}, onLesson() {} },
  };
  const detail = renderToStaticMarkup(
    createElement(DetailDialog, {
      ...dialog,
      target: { kind: "lesson", lesson },
    })
  );
  assert.match(detail, /（代課）/);
  assert.match(detail, /教學時數/);
  assert.match(detail, /aria-label="Student One（F.1）的出席狀態"/);
  assert.match(detail, /<option value="出席" selected="">出席<\/option>/);
  assert.doesNotMatch(detail, /老師請假|編輯課堂|原定/);
  const cell = renderToStaticMarkup(
    createElement(DetailDialog, {
      ...dialog,
      target: {
        kind: "cell",
        date,
        student: data.students[0],
        items: [{ lesson, status: "出席" }],
      },
    })
  );
  assert.match(cell, / 點名<\/button>/);
  assert.match(cell, /09:00–10:00/);
  assert.doesNotMatch(cell, /教學時數/);
  assert.doesNotMatch(cell, /<form\b/);

  const legacy = renderToStaticMarkup(
    createElement(DetailDialog, {
      ...dialog,
      target: { kind: "lesson", lesson: data.lessons[0] },
    })
  );
  assert.doesNotMatch(legacy, /儲存出席紀錄/);
});

test("attendance shows records for the selected Monday to Sunday across years", () => {
  const week = "2026-12-28";
  const today = "2027-01-01";
  const html = renderToStaticMarkup(
    createElement(AttendancePage, {
      ...props,
      week,
      today,
      data: {
        ...data,
        timetable: [
          {
            class_id: "C1",
            day: "Wed",
            start: "09:00",
            end: "10:00",
            subject: "Piano",
            teacher: "T1",
            students: ["S1"],
            from: "2026-12-30",
            until: null,
          },
        ],
        lessons: ["2026-12-27", week, "2027-01-03", "2027-01-04"].map(
          (date) => ({ ...data.lessons[0], id: `${date}:C1`, date })
        ),
      },
    })
  );
  assert.match(html, /2026年12月28日 至 2027年1月3日出席紀錄/);
  assert.match(
    html,
    /type="date"[^>]+aria-label="選擇日期"[^>]+value="2026-12-28"/
  );
  assert.match(html, /aria-label="上一週"/);
  assert.match(html, /aria-label="下一週"/);
  assert.match(html, />本週<\/button>/);
  assert.match(html, /aria-label="首個完整課表週"/);
  assert.deepEqual(
    [...html.matchAll(/<time datetime="([^"]+)"/gi)].map((match) => match[1]),
    ["2027-01-01", "2026-12-28", "2027-01-03"]
  );
});

test("timetable and attendance name a festival closure while showing saved lessons", () => {
  const date = "2027-02-07";
  const week = "2027-02-01";
  const saved = { ...data.lessons[0], id: `${date}:C1`, date };
  const holidayData: Data = {
    ...data,
    timetable: [{
      class_id: "C2", day: "Sun", start: "11:00", end: "12:00", subject: "Skipped class",
      teacher: "T1", students: ["S1"], from: "2026-12-01", until: null,
    }],
    lessons: [saved],
  };
  for (const Page of [SchedulePage, AttendancePage]) {
    const html = renderToStaticMarkup(createElement(Page, { ...props, data: holidayData, week, today: date }));
    assert.match(html, /農曆年初二 · 固定課堂停課/);
    assert.doesNotMatch(html, /Skipped class/);
  }
  const dialog = (lessons: Data["lessons"]) => renderToStaticMarkup(
    createElement(DetailDialog, {
      data: { ...holidayData, lessons },
      target: { kind: "day", date },
      onClose() {},
    })
  );
  assert.match(dialog([]), /農曆年初二，固定課堂停課。/);
  assert.match(dialog([saved]), /Piano.*0 小時.*假期.*出席/);
});

test("missing historical hours are flagged only on teaching days", () => {
  const html = renderToStaticMarkup(
    createElement(HoursPage, {
      ...props,
      month: "2027-01",
      data: {
        ...data,
        historical_attendance: ["2027-01-01", "2027-01-03"].map((date) => ({
          date,
          attendance: { S1: "出席" },
        })),
      },
    })
  );
  const note = html.match(/<p role="note"[^>]*>(.*?)<\/p>/)?.[1] ?? "";
  assert.match(note, /1月3日/);
  assert.doesNotMatch(note, /1月1日/);
});

test("teaching hours still displays the full selected month", () => {
  const html = renderToStaticMarkup(
    createElement(HoursPage, { ...props, month: "2027-01" })
  );
  assert.match(html, /2027 年 1 月教學時數/);
  assert.match(
    html,
    /type="month"[^>]+aria-label="選擇月份"[^>]+value="2027-01"/
  );
  assert.match(html, />本月<\/button>/);
  assert.match(html, /datetime="2027-01-01"/i);
  assert.match(html, /datetime="2027-01-31"/i);
});

test("teacher history numbers records from earliest to latest and keeps totals and substitute labels", () => {
  const lesson = data.lessons[0];
  const html = renderToStaticMarkup(
    createElement(ProfilesPage, {
      ...props,
      canEdit: true,
      kind: "teachers",
      personId: "T1",
      data: {
        ...data,
        teachers: [
          ...data.teachers,
          { id: "T2", name: "Teacher Two", active: true },
        ],
        lessons: [
          lesson,
          {
            ...lesson,
            id: "2026-10-06:C1",
            date: "2026-10-06",
            scheduled_teacher: "T2",
            actual_teacher: "T1",
          },
        ],
        historical_hours: [{ teacher_id: "T1", date: "2026-10-02", hours: 3 }],
      },
    })
  );
  assert.match(html, /本月合計 .*5 小時/);
  const history = html.match(/<ol\b[^>]*>(.*?)<\/ol>/)?.[1] ?? "";
  assert.deepEqual(
    [...history.matchAll(/>(\d+\.)<\/span>/g)].map((match) => match[1]),
    ["1.", "2.", "3."]
  );
  assert.match(
    history,
    /10月2日.*歷史教學時數 3 小時.*10月5日.*10月6日.*（代課）/
  );
  assert.doesNotMatch(history, /1 小時/);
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

test("admin lesson details offer the single-day editor for recurring lessons", () => {
  const lesson = data.lessons[0];
  const html = renderToStaticMarkup(
    createElement(DetailDialog, {
      data: {
        ...data,
        timetable: [
          {
            class_id: lesson.class_id,
            day: "Mon",
            start: lesson.start,
            end: lesson.end,
            subject: lesson.subject,
            teacher: lesson.scheduled_teacher,
            students: [data.students[0].id],
            from: lesson.date,
            until: null,
          },
        ],
      },
      target: { kind: "lesson", lesson },
      onClose() {},
      onEdit() {},
    })
  );
  assert.match(html, /編輯課堂<\/button>/);
  assert.doesNotMatch(html, /編輯固定課堂/);
});

test("admin roll call and attendance cells offer attendance entry for saved lessons", () => {
  const lesson = data.lessons[0];
  for (const target of [
    { kind: "day" as const, date: lesson.date },
    {
      kind: "cell" as const,
      date: lesson.date,
      student: data.students[0],
      items: [{ lesson, status: "出席" }],
    },
  ]) {
    const html = renderToStaticMarkup(
      createElement(DetailDialog, {
        data,
        target,
        onClose() {},
        onEdit() {},
      })
    );
    assert.match(html, /記錄出席<\/button>/);
    assert.doesNotMatch(html, /編輯固定課堂|編輯課堂/);
  }
});
