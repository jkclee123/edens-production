import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "@/tests/render-with-router";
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
  rollCall: { revision: 1, async save() { return 2; } },
};

test("teacher filters omit inactive teachers while retaining their past records", () => {
  const editor = {
    ...props,
    canEdit: true,
    data: {
      ...data,
      teachers: [
        { ...data.teachers[0], active: false },
        { id: "T2", name: "Teacher Two", active: true },
      ],
    },
  };
  for (const html of [
    renderToStaticMarkup(createElement(AttendancePage, editor)),
    renderToStaticMarkup(createElement(SchedulePage, editor)),
  ]) {
    const filter =
      html.match(/<select[^>]*aria-label="篩選教師".*?<\/select>/)?.[0] ?? "";
    assert.match(filter, /全部教師.*Teacher Two/);
    assert.doesNotMatch(filter, /Teacher One|停用/);
    assert.match(html, /Teacher One/);
  }
});

test("assigned viewers see scoped records without all-teacher controls", () => {
  const schedule = renderToStaticMarkup(createElement(SchedulePage, props));
  assert.match(schedule, /Piano/);
  assert.doesNotMatch(schedule, /所有教師|全部教師|全體教師|新增固定課堂/);

  const attendance = renderToStaticMarkup(createElement(AttendancePage, props));
  assert.match(attendance, /Student One/);
  assert.match(attendance, /出席/);
  assert.match(attendance, /Teacher One/);
  assert.match(weekTable(attendance), /<td[^>]*>.*>09:00<.*Teacher One.*>出席</);
  assert.doesNotMatch(weekTable(attendance), /<select\b/);
  assert.match(attendance, /> 點名<\/button>/);
  assert.doesNotMatch(attendance, /所有教師|全部教師|全體教師/);

  const hours = renderToStaticMarkup(createElement(HoursPage, props));
  assert.match(hours, /Teacher One/);
  assert.doesNotMatch(hours, /搜尋教師|全體教師/);
});

test("viewer attendance shows pending saved substitutions and planned lessons for their teacher", () => {
  const weekData: Data = {
    ...data,
    students: [
      ...data.students,
      { id: "S2", name: "Student Two", grade: "F.2", active: false },
      { id: "S3", name: "Student Three", grade: "F.3", active: true },
    ],
    lessons: [
      {
        ...data.lessons[0],
        scheduled_teacher: "T2",
        actual_teacher: "T1",
        attendance: { S1: null },
      },
      {
        ...data.lessons[0],
        id: "2026-10-06:C1",
        date: "2026-10-06",
        actual_teacher: "T2",
        attendance: { S1: "出席", S3: "出席" },
      },
    ],
    timetable: [{
      class_id: "C2", day: "Wed", start: "11:00", end: "12:00", subject: "Planned",
      teacher: "T1", students: ["S2"], from: props.week, until: null,
    }],
  };
  const attendance = renderToStaticMarkup(
    createElement(AttendancePage, { ...props, data: weekData })
  );
  const table = weekTable(attendance);
  assert.match(table, /Student One.*<td[^>]*>.*>09:00<.*Teacher One.*>待記錄</);
  assert.match(table, /Student Two.*<td[^>]*>.*>11:00<.*原定 Teacher One.*>待記錄</);
  assert.match(attendance, /顯示 2 位學生 · 2 個日期/);
  assert.doesNotMatch(attendance, /Student Three/);
  assert.doesNotMatch(table, /2026-10-06|<select\b/);

  const profile = renderToStaticMarkup(createElement(ProfilesPage, {
    ...props, data: { ...weekData, lessons: [] }, kind: "students", personId: "S2",
  }));
  assert.match(profile, /本月尚無出席紀錄/);
  assert.doesNotMatch(profile, /待記錄/);
});

test("unfiltered editor attendance lists all students even in an empty week", () => {
  const render = (week: string) =>
    renderToStaticMarkup(
      createElement(AttendancePage, {
        ...props,
        week,
        canEdit: true,
        data: {
          ...data,
          students: [
            ...data.students,
            { id: "S2", name: "Student Two", grade: "F.2", active: true },
            { id: "S3", name: "Former Student", grade: "F.3", active: false },
          ],
          lessons: [{ ...data.lessons[0], attendance: { S1: null } }],
        },
      })
    );

  const scheduled = render(props.week);
  const empty = render("2026-10-12");
  for (const html of [scheduled, empty]) {
    assert.match(html, /Student One.*Student Two.*Former Student/);
    assert.match(html, /aria-label="篩選教師"/);
    assert.doesNotMatch(weekTable(html), /<select\b/);
  }
  assert.match(weekTable(scheduled), /Student One.*<td[^>]*>.*>09:00<.*Teacher One.*>待記錄</);
  assert.equal(weekTable(scheduled).match(/>待記錄</g)?.length, 1);
  assert.match(scheduled, /顯示 3 位學生 · 1 個日期/);
  assert.match(empty, /顯示 3 位學生 · 0 個日期/);
  assert.doesNotMatch(empty, /待記錄/);
});

test("unassigned viewers see no attendance cells or marking controls", () => {
  const attendance = renderToStaticMarkup(
    createElement(AttendancePage, {
      ...props,
      data: { ...data, teachers: [] },
    })
  );
  assert.doesNotMatch(attendance, /點名|Student One|<td\b/);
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
  const table = weekTable(html);
  assert.deepEqual(
    [...table.matchAll(/<time datetime="(\d{4}-\d\d-\d\d)"/gi)].map((match) => match[1]),
    ["2026-12-28", "2026-12-30", "2027-01-03"]
  );
});

function dayView(html: string) {
  return (
    html.match(/<div class="md:hidden">(.*?)<div class="hidden md:block">/)?.[1] ?? ""
  );
}

function weekTable(html: string) {
  return html.match(/<table.*?<\/table>/)?.[0] ?? "";
}

test("the linked attendance day stays selected after midnight", () => {
  const date = "2026-12-27";
  const week = "2026-12-21";
  const html = renderToStaticMarkup(createElement(AttendancePage, {
    ...props,
    canEdit: true,
    today: "2026-12-28",
    week,
    linkedAttendanceDate: date,
    data: {
      ...data,
      lessons: [{ ...data.lessons[0], id: `${date}:C1`, date }],
    },
  }));
  assert.match(html, /2026年12月21日 至 12月27日出席紀錄/);
  assert.match(dayView(html), /aria-label="2026年12月27日星期日" aria-pressed="true"/);
  assert.match(dayView(html), /Student One.*<select[^>]+aria-label="[^"]*Student One[^"]*09:00[^"]*Teacher One[^"]*出席狀態"/);
  assert.match(weekTable(html), /<select[^>]*aria-label="[^"]*Student One[^"]*12月27日[^"]*09:00[^"]*Piano[^"]*Teacher One[^"]*出席狀態"/);
});

test("the mobile date strip selects today even without records and includes all seven dates across years", () => {
  const week = "2026-12-28";
  const today = "2027-01-01";
  const html = renderToStaticMarkup(
    createElement(AttendancePage, {
      ...props,
      week,
      today,
      data: {
        ...data,
        lessons: [{ ...data.lessons[0], id: `${week}:C1`, date: week }],
      },
    })
  );
  const mobile = dayView(html);
  assert.match(html, /type="date"[^>]+md:hidden[^>]+value="2027-01-01"/);
  assert.deepEqual(
    [...mobile.matchAll(/<time datetime="(\d{4}-\d\d-\d\d)"/gi)].map((match) => match[1]),
    [
      week,
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      today,
      "2027-01-02",
      "2027-01-03",
    ]
  );
  assert.match(
    mobile,
    /aria-label="2027年1月1日星期五" aria-current="date" aria-pressed="true"/
  );
  assert.equal([...mobile.matchAll(/aria-pressed="false"/g)].length, 6);
  assert.match(mobile, /當日沒有這位教師的出席紀錄。/);
  assert.doesNotMatch(mobile, /Student One/);
  assert.match(html, /<table.*Student One.*<\/table>/);
});

test("a past mobile week defaults to the first pending date and shows only its students", () => {
  const nextDay = "2026-10-06";
  const weekData: Data = {
    ...data,
    students: [
      ...data.students,
      { id: "S2", name: "Pending Student", grade: "F.2", active: true },
      { id: "S3", name: "Earlier Student", grade: "F.3", active: true },
    ],
    lessons: [
      { ...data.lessons[0], attendance: { S3: "出席" } },
      {
        ...data.lessons[0],
        id: `${nextDay}:C1`,
        date: nextDay,
        attendance: { S1: "出席", S2: null },
      },
      {
        ...data.lessons[0],
        id: `${nextDay}:C2`,
        date: nextDay,
        attendance: { S2: "學生請假" },
      },
    ],
  };
  const render = (data: Data) =>
    dayView(
      renderToStaticMarkup(
        createElement(AttendancePage, { ...props, today: "2026-10-12", data })
      )
    );
  const mobile = render(weekData);
  assert.match(mobile, /aria-label="2026年10月6日星期二" aria-pressed="true"/);
  assert.match(
    mobile,
    /Pending Student.*F\.2.*待記錄.*學生請假.*Student One.*F\.1/
  );
  assert.doesNotMatch(mobile, /<select\b/);
  assert.doesNotMatch(mobile, /Earlier Student/);

  const recorded = render({ ...weekData, lessons: weekData.lessons.slice(0, 1) });
  assert.match(recorded, /aria-label="2026年10月5日星期一" aria-pressed="true"/);
  assert.match(recorded, /Earlier Student/);

  const empty = render({ ...weekData, lessons: [] });
  assert.match(empty, /aria-label="2026年10月5日星期一" aria-pressed="true"/);
  assert.match(empty, /當日沒有這位教師的出席紀錄。/);
});

test("the timetable and day dialog name the holiday and attendance keeps its saved cell", () => {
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
  const pageProps = { ...props, data: holidayData, week, today: date };
  const schedule = renderToStaticMarkup(createElement(SchedulePage, pageProps));
  assert.match(schedule, /農曆年初二 · 固定課堂停課/);
  assert.doesNotMatch(schedule, /Skipped class/);
  const attendance = renderToStaticMarkup(
    createElement(AttendancePage, pageProps)
  );
  assert.doesNotMatch(attendance, /農曆年初二|固定課堂停課/);
  assert.match(weekTable(attendance), /<td[^>]*>.*>09:00<.*Teacher One.*>出席</);
  assert.doesNotMatch(weekTable(attendance), /<select\b/);
  const dialog = (lessons: Data["lessons"]) => renderToStaticMarkup(
    createElement(DetailDialog, {
      data: { ...holidayData, lessons },
      target: { kind: "day", date },
      onClose() {},
    })
  );
  assert.match(dialog([]), /農曆年初二，固定課堂停課。/);
  assert.match(dialog([saved]), /Piano.*0 小時.*假期.*農曆年初二.*出席/);
});

test("the marking dialog starts with lessons that still need attendance", () => {
  const date = props.week;
  const entries: Partial<Data["lessons"][number]>[] = [
    { subject: "Recorded", attendance: { S1: "出席" } },
    { subject: "Cancelled", attendance: { S1: null }, cancelled: true },
    { subject: "Weather", attendance: { S1: null, S2: "天氣" } },
    { subject: "Partly recorded", attendance: { S1: "出席", S2: null } },
    { subject: "Unrecorded", attendance: { S1: null } },
    { subject: "Empty roster", attendance: {} },
  ];
  const dialog = renderToStaticMarkup(
    createElement(DetailDialog, {
      data: {
        ...data,
        lessons: entries.map((entry, i) => ({
          ...data.lessons[0],
          ...entry,
          id: `${date}:C${i + 1}`,
          start: `${10 + i}:00`,
        })),
      },
      target: { kind: "day", date },
      onClose() {},
    })
  );
  assert.deepEqual(
    [...dialog.matchAll(/<h3[^>]*>([^<]+)</g)].map((match) => match[1].trim()),
    [
      "Partly recorded",
      "Unrecorded",
      "Recorded",
      "Cancelled",
      "Weather",
      "Empty roster",
    ]
  );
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

test("teaching hours lists and totals only active teachers", () => {
  const html = renderToStaticMarkup(
    createElement(HoursPage, {
      ...props,
      canEdit: true,
      data: {
        ...data,
        teachers: [
          ...data.teachers,
          { id: "T2", name: "Former Teacher", active: false },
        ],
        lessons: [],
        historical_hours: [
          { teacher_id: "T1", date: "2026-10-05", hours: 2 },
          { teacher_id: "T2", date: "2026-10-05", hours: 3 },
        ],
      },
    })
  );
  assert.match(html, /Teacher One/);
  assert.doesNotMatch(html, /Former Teacher/);
  assert.match(html, /全體教師合計 <strong[^>]*>2<\/strong>/);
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

test("profile lists show only active people without a roster dropdown", () => {
  const roster = {
    ...data,
    teachers: [...data.teachers, { id: "T2", name: "Former Teacher", active: false }],
    students: [
      ...data.students,
      { id: "S2", name: "Former Student", grade: "F.2", active: false },
    ],
  };
  for (const kind of ["teachers", "students"] as const) {
    const html = renderToStaticMarkup(
      createElement(ProfilesPage, { ...props, data: roster, kind, canEdit: true })
    );
    assert.match(html, kind === "teachers" ? /Teacher One/ : /Student One.*F\.1/);
    assert.doesNotMatch(html, /Former|停用|學生名單範圍|現有學生|全部名冊/);
  }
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
