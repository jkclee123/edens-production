import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "@/tests/render-with-router";
import { lessons, totals } from "@/lib/cdf/engine";
import type { Data, Lesson, Slot } from "@/lib/cdf/types";
import { AttendancePage } from "./attendance-hours";
import { ProfilesPage } from "./profiles";
import {
  attendanceIndex,
  attendanceLinkDate,
  attendanceTeacher,
  creditedLessons,
  displayLessonNotes,
  displaySaveError,
  monthDates,
  scheduleTeacher,
  shiftDate,
  teacherName,
  weeklyAttendanceOrder,
} from "./view-data";

const rollCall = {
  revision: 1,
  async save() { return 2; },
};

test("attendance links require one calendar date in a representable week", () => {
  assert.equal(attendanceLinkDate(["2026-12-27"]), "2026-12-27");
  assert.equal(attendanceLinkDate(["2028-02-29"]), "2028-02-29");
  for (const dates of [
    [],
    [""],
    ["2026-12-27", "2026-12-27"],
    ["2026-2-01"],
    ["2026-02-29"],
    ["2026-13-01"],
    ["2026-12-27T00:00:00+08:00"],
    ["0000-12-27"],
    ["9999-12-31"],
  ]) {
    assert.equal(attendanceLinkDate(dates), undefined);
  }
});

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

test("weekly teacher filtering keeps pending substitutions and removes unrelated lessons", () => {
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
  const filtered = attendanceIndex(fixture, dates, entries, {
    teacherId: "T003",
    includePending: true,
  });
  assert.deepEqual([...filtered.keys()], ["S001"]);
  assert.deepEqual([...filtered.get("S001")!.keys()], dates);
  assert.deepEqual(filtered.get("S001")!.get(date), [
    { lesson: entries[0], status: "出席" },
  ]);
  assert.deepEqual(filtered.get("S001")!.get(dates[1]), [
    { lesson: entries[2], status: "待記錄" },
  ]);
  assert.equal(
    attendanceIndex(fixture, dates, entries, {
      teacherId: slot.teacher,
      includePending: true,
    }).size,
    0
  );
});

test("weekly attendance uses pending-first order automatically and teacher order for a selected date", () => {
  const nextDay = shiftDate(date, 1);
  const roster = ["S003", "S002", "S004", "S001"].map((id) => ({
    ...fixture.students[0],
    id,
    name: `Student ${id}`,
  }));
  const records = [
    saved(slot, { attendance: { S001: "出席", S002: "出席", S004: null } }),
    saved(second, { attendance: { S001: "出席", S002: null } }),
    saved(slot, {
      date: nextDay,
      id: `${nextDay}:${slot.class_id}`,
      attendance: { S001: null, S002: "出席", S003: null },
    }),
  ];
  const visibleDates = [date, nextDay];
  const data = {
    ...fixture,
    students: roster,
    teachers: [
      { id: slot.teacher, name: "Ada", active: true },
      { id: second.teacher, name: "Zara", active: true },
    ],
    lessons: records,
  };
  const index = attendanceIndex(data, visibleDates, records, {
    includePending: true,
  });
  function order(today: string, selected?: string) {
    const { priorityDate, orderedStudents } = weeklyAttendanceOrder(
      roster,
      visibleDates,
      index,
      today,
      (id) => teacherName(data, id),
      selected
    );
    return [priorityDate, ...orderedStudents.map((student) => student.id)];
  }
  assert.deepEqual(order(nextDay), [nextDay, "S003", "S001", "S002", "S004"]);
  assert.deepEqual(order(dates[1]), [date, "S002", "S004", "S001", "S003"]);
  assert.deepEqual(order(nextDay, date), [date, "S004", "S001", "S002", "S003"]);
  assert.deepEqual(order(nextDay, dates[1]), order(nextDay));

  function renderAttendance(linkedAttendanceDate?: string) {
    return renderToStaticMarkup(
      createElement(AttendancePage, {
        data,
        week: date,
        today: dates[1],
        canEdit: true,
        linkedAttendanceDate,
        rollCall,
        onWeek() {},
        onDetail() {},
      })
    );
  }
  const html = renderAttendance();
  assert.match(
    html,
    /aria-sort="other"[^>]*><button[^>]*1月7日按教師姓名 A–Z 排序，每位教師的待記錄學生優先" aria-pressed="false" aria-description="目前按這天排序，待記錄學生優先"/
  );
  assert.match(
    html,
    /1月8日按教師姓名 A–Z 排序，每位教師的待記錄學生優先" aria-pressed="false"/
  );
  const selectedHtml = renderAttendance(date);
  assert.match(
    selectedHtml,
    /aria-sort="other"[^>]*><button[^>]*1月7日按教師姓名 A–Z 排序，每位教師的待記錄學生優先" aria-pressed="true"/
  );
  assert.doesNotMatch(
    selectedHtml,
    /aria-description="目前按這天排序，待記錄學生優先"/
  );
  const rows = [...html.matchAll(/<tr>(.*?)<\/tr>/g)].slice(1);
  assert.deepEqual(
    rows.map((row) => row[1].match(/Student (S\d+)/)?.[1]),
    ["S002", "S004", "S001", "S003"]
  );
  assert.ok(rows.every((row) => [...row[1].matchAll(/<td\b/g)].length === 2));
  const firstCell = rows[0][1].match(/<td\b.*?<\/td>/)?.[0] ?? "";
  assert.deepEqual(
    [...firstCell.matchAll(/<select[^>]*aria-label="([^"]*)"/g)].map(
      ([, label]) => label
    ),
    [
      "Student S002 1月7日 17:00 Example Zara 出席狀態",
      "Student S002 1月7日 16:00 Example Ada 出席狀態",
    ]
  );
  const selectedRows = [...selectedHtml.matchAll(/<tr>(.*?)<\/tr>/g)].slice(1);
  assert.deepEqual(
    selectedRows.map((row) => row[1].match(/Student (S\d+)/)?.[1]),
    ["S004", "S001", "S002", "S003"]
  );
});

test("selected-date groups follow the teacher on the first displayed attendance item", () => {
  const roster = [
    "S007", "S001", "S009", "S003", "S002", "S004", "S005", "S006",
  ].map((id) => ({ ...fixture.students[0], id }));
  const data = {
    ...fixture,
    students: roster,
    teachers: [
      { id: slot.teacher, name: "Zara", active: true },
      { id: second.teacher, name: "Ada", active: true },
    ],
  };
  const records = [
    saved(slot, {
      actual_teacher: second.teacher,
      attendance: { S001: "出席", S002: "出席" },
    }),
    saved(second, {
      planned: true,
      actual_teacher: slot.teacher,
      attendance: { S003: null },
    }),
    saved(slot, { attendance: { S002: null, S004: null, S006: "出席" } }),
    saved(second, {
      actual_teacher: slot.teacher,
      attendance: { S005: "老師請假" },
    }),
  ];
  const index = attendanceIndex(data, [date], records, { includePending: true });
  const result = weeklyAttendanceOrder(
    roster,
    [date],
    index,
    date,
    (id) => teacherName(data, id),
    date
  );
  assert.deepEqual(
    result.orderedStudents.map((student) => student.id),
    ["S003", "S001", "S005", "S002", "S004", "S006", "S007", "S009"]
  );
});

test("recorded attendance stays above blank cells when no marks are pending", () => {
  const roster = ["S001", "S002", "S003", "S004", "S005"].map((id) => ({
    ...fixture.students[0],
    id,
  }));
  const records = [
    saved(slot, { attendance: { S002: "學生請假", S005: "缺席" } }),
    saved(second, { attendance: { S004: "假期" } }),
  ];
  const index = attendanceIndex(fixture, [date], records, {
    includePending: true,
  });
  const result = weeklyAttendanceOrder(
    roster,
    [date],
    index,
    dates[1],
    (id) => teacherName(fixture, id)
  );
  assert.equal(result.priorityDate, date);
  assert.deepEqual(
    result.orderedStudents.map((student) => student.id),
    ["S002", "S004", "S005", "S001", "S003"]
  );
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

test("shows the lesson mark and lists former students in the editor table", () => {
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
      week: date,
      today: date,
      canEdit: true,
      rollCall,
      onWeek() {},
      onDetail() {},
    })
  );
  assert.match(html, /選擇日期/);
  assert.match(html, /點名/);
  assert.match(html, /aria-label="篩選教師"/);
  assert.match(html, /全部教師/);
  assert.match(html, /Former Student/);
  assert.doesNotMatch(html, /搜尋學生|aria-label="Former Student/);
  const table = html.match(/<table.*?<\/table>/)?.[0] ?? "";
  assert.match(table, /<select[^>]*aria-label="Example Student 1月7日 16:00 Example .*出席狀態"/);
  assert.match(table, /<option value="學生請假" selected="">學生請假<\/option>/);
  assert.equal(table.match(/<select\b/g)?.length, 1);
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
    { teacherId: slot.teacher }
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

test("month dates handle leap years and the calendar upper bound", () => {
  assert.equal(monthDates("2032-02").length, 29);
  assert.equal(monthDates("9999-12").at(-1), "9999-12-31");
});
