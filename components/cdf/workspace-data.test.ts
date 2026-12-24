import assert from "node:assert/strict";
import { test } from "node:test";
import type { Lesson } from "@/lib/cdf/types";
import {
  canRecordAttendance,
  resolveSnapshot,
  resolveViewerDetail,
  type Snapshot,
} from "./workspace-data";

const base: Snapshot = {
  revision: 12,
  canEdit: true,
  data: {
    students: [
      { id: "S1", name: "One", grade: "F.1", active: true },
      { id: "S2", name: "Two", grade: "F.2", active: true },
    ],
    teachers: [{ id: "T1", name: "Teacher", active: true }],
    timetable: [],
    lessons: [],
    historical_hours: [],
    historical_attendance: [],
  },
};

test("applies replacements and appends by position without copying untouched rows or tables", () => {
  const updated = { ...base.data.students[0], active: false };
  const added = { id: "S3", name: "Three", grade: "F.3", active: true };
  const newTeacher = { id: "T2", name: "New Teacher", active: true };
  const next = resolveSnapshot(base, {
    revision: 15,
    canEdit: true,
    delta: {
      students: [
        { position: 2, value: added },
        { position: 0, value: updated },
      ],
      teachers: [{ position: 1, value: newTeacher }],
    },
  });
  assert.equal(next.revision, 15);
  assert.notEqual(next.data, base.data);
  assert.deepEqual(next.data.students, [updated, base.data.students[1], added]);
  assert.equal(next.data.students[1], base.data.students[1]);
  assert.equal(next.data.teachers[0], base.data.teachers[0]);
  assert.equal(next.data.teachers[1], newTeacher);
  assert.equal(next.data.lessons, base.data.lessons);
  assert.equal(
    next.data.historical_attendance,
    base.data.historical_attendance
  );
  assert.equal(base.data.students.length, 2);
  assert.equal(base.data.students[0].active, true);
});

test("replaces a full snapshot when switching roles and only accepts editor deltas", () => {
  assert.equal(resolveSnapshot(null, base), base);
  assert.equal(resolveSnapshot({ ...base, revision: 9 }, base), base);
  const restricted = {
    revision: "T1:12",
    canEdit: false,
    data: { ...base.data, students: [base.data.students[0]] },
  } satisfies Snapshot;
  assert.equal(resolveSnapshot(base, restricted), restricted);
  assert.throws(() =>
    resolveSnapshot(base, { revision: 12, canEdit: false, delta: {} })
  );
  assert.throws(() =>
    resolveSnapshot(restricted, { revision: 12, canEdit: true, delta: {} })
  );
});

const date = "2026-10-05";
const lesson: Lesson = {
  id: `${date}:C1`,
  class_id: "C1",
  date,
  subject: "Math",
  start: "09:00",
  end: "10:00",
  scheduled_teacher: "T1",
  attendance: { S1: "出席" },
  cancelled: false,
};
const viewer = {
  revision: "T1:12",
  canEdit: false,
  data: { ...base.data, students: [base.data.students[0]], lessons: [lesson] },
} satisfies Snapshot;

test("assigned viewer day details survive polling and close when access changes", () => {
  const target = { kind: "day", date } as const;
  const refreshed = { ...viewer, revision: "T1:13" };
  assert.equal(resolveViewerDetail(refreshed, viewer, target), target);
  for (const teachers of [
    [],
    [{ id: "T2", name: "Replacement", active: true }],
  ]) {
    assert.equal(
      resolveViewerDetail(
        { ...refreshed, data: { ...refreshed.data, teachers } },
        viewer,
        target
      ),
      null
    );
  }
  assert.equal(resolveViewerDetail(refreshed, base, target), null);
});

test("attendance marking requires an own retained lesson with students", () => {
  const retained = { ...lesson, date: "2026-12-01" };
  assert.equal(canRecordAttendance(viewer.data, retained), true);
  assert.equal(
    canRecordAttendance(viewer.data, { ...retained, planned: true }),
    true
  );
  assert.equal(
    canRecordAttendance(viewer.data, {
      ...retained,
      scheduled_teacher: "T2",
      actual_teacher: "T1",
    }),
    true
  );
  for (const ineligible of [
    lesson,
    { ...retained, cancelled: true },
    { ...retained, actual_teacher: "T2" },
    { ...retained, attendance: {} },
  ]) {
    assert.equal(canRecordAttendance(viewer.data, ineligible), false);
  }
});

test("viewer lesson details follow refreshes and close when the lesson or assignment disappears", () => {
  const target = { kind: "lesson", lesson } as const;
  const changed = { ...lesson, subject: "English" };
  const next = {
    ...viewer,
    revision: "T1:13",
    data: { ...viewer.data, lessons: [changed] },
  };
  assert.deepEqual(resolveViewerDetail(next, viewer, target), {
    kind: "lesson",
    lesson: changed,
  });
  assert.equal(
    resolveViewerDetail(
      {
        ...next,
        data: { ...next.data, lessons: [] },
      },
      viewer,
      target
    ),
    null
  );
  assert.equal(
    resolveViewerDetail(
      {
        ...next,
        revision: "T2:13",
        data: {
          ...next.data,
          teachers: [{ id: "T2", name: "New teacher", active: true }],
        },
      },
      viewer,
      target
    ),
    null
  );
  assert.equal(
    resolveViewerDetail(
      {
        ...next,
        revision: ":13",
        data: { ...next.data, teachers: [] },
      },
      viewer,
      target
    ),
    null
  );
});

test("viewer attendance dialogs refresh the day and preserve a selected lesson from student history", () => {
  const student = { ...viewer.data.students[0], name: "Updated" };
  const changed: Lesson = { ...lesson, attendance: { S1: "缺席" } };
  const added: Lesson = {
    ...lesson,
    id: `${date}:C2`,
    class_id: "C2",
    start: "10:00",
    end: "11:00",
  };
  const next = {
    ...viewer,
    revision: "T1:13",
    data: { ...viewer.data, students: [student], lessons: [changed, added] },
  };
  const target = {
    kind: "cell",
    student: viewer.data.students[0],
    date,
    items: [{ lesson, status: "出席" }],
  } satisfies Parameters<typeof resolveViewerDetail>[2];
  assert.deepEqual(resolveViewerDetail(next, viewer, target), {
    ...target,
    student,
    items: [
      { lesson: changed, status: "缺席" },
      { lesson: added, status: "出席" },
    ],
  });
  const selected = { ...target, lessonId: lesson.id };
  assert.deepEqual(resolveViewerDetail(next, viewer, selected), {
    ...selected,
    student,
    items: [{ lesson: changed, status: "缺席" }],
  });
  assert.equal(
    resolveViewerDetail(
      {
        ...next,
        data: { ...next.data, lessons: [added] },
      },
      viewer,
      selected
    ),
    null
  );
});

test("pending weekly cells stay open with refreshed lessons scoped to the viewer", () => {
  const pending: Lesson = {
    ...lesson,
    attendance: { S1: null },
    scheduled_teacher: "T2",
    actual_teacher: "T1",
  };
  const previous = {
    ...viewer,
    data: { ...viewer.data, lessons: [pending] },
  };
  const student = { ...viewer.data.students[0], name: "Updated" };
  const changed = { ...pending, subject: "English" };
  const foreign = {
    ...lesson,
    id: `${date}:C2`,
    class_id: "C2",
    actual_teacher: "T2",
  };
  const next = {
    ...previous,
    revision: "T1:13",
    data: { ...previous.data, students: [student], lessons: [changed, foreign] },
  };
  const target = {
    kind: "cell",
    student: previous.data.students[0],
    date,
    items: [{ lesson: pending, status: "待記錄" }],
  } satisfies Parameters<typeof resolveViewerDetail>[2];

  assert.deepEqual(resolveViewerDetail(next, previous, target), {
    ...target,
    student,
    items: [{ lesson: changed, status: "待記錄" }],
  });
  assert.equal(
    resolveViewerDetail(next, previous, { ...target, lessonId: pending.id }),
    null
  );
  assert.equal(
    resolveViewerDetail(
      { ...next, data: { ...next.data, lessons: [foreign] } },
      previous,
      target
    ),
    null
  );
});
