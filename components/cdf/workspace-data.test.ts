import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveSnapshot, type Snapshot } from "./workspace-data";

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

test("accepts a full snapshot and preserves data for a delta with only a role change", () => {
  assert.equal(resolveSnapshot(null, base), base);
  assert.equal(resolveSnapshot({ ...base, revision: 9 }, base), base);
  const next = resolveSnapshot(base, {
    revision: base.revision,
    canEdit: false,
    delta: { students: [] },
  });
  assert.equal(next.canEdit, false);
  assert.equal(next.data, base.data);
});
