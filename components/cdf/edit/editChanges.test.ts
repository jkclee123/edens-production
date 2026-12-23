import assert from "node:assert/strict";
import { test } from "node:test";
import { applyChange } from "@/lib/cdf/changes";
import { hours, lessons } from "@/lib/cdf/engine";
import type { Data, Slot } from "@/lib/cdf/types";
import {
  attendanceError,
  lessonTransfer,
  newClassId,
  nextId,
  slotEdits,
} from "./editChanges";

const date = "2030-01-14";
const source: Slot = {
  class_id: "C001",
  day: "Mon",
  start: "16:00",
  end: "17:00",
  subject: "課堂 A",
  teacher: "T001",
  students: ["S001", "S002"],
  from: "2030-01-07",
  until: null,
};
const destination: Slot = {
  ...source,
  class_id: "C004",
  start: "17:00",
  end: "18:00",
  subject: "課堂 B",
  students: ["S003"],
  until: "2030-02-04",
};
const data: Data = {
  students: ["小明", "小美", "小華"].map((name, index) => ({
    id: `S00${index + 1}`,
    name,
    grade: "F.1",
    active: true,
  })),
  teachers: [{ id: "T001", name: "教師 A", active: true }],
  timetable: [source, destination],
  lessons: [],
  historical_attendance: [],
  historical_hours: [],
};

test("new ID follows the highest retained ID, including inactive people and one-off classes", () => {
  const [plan] = lessons(data, date, date);
  const dated = { ...plan, id: `${date}:C087`, class_id: "C087" };
  assert.equal(nextId("S", ["S001", "S014", "S009"]), "S015");
  assert.equal(newClassId({ ...data, lessons: [dated] }), "C088");
});

test("a permanent transfer updates both classes from its date and preserves old versions and end dates", () => {
  const changed = applyChange(
    data,
    slotEdits(date, "S001", source, destination)
  );
  const [oldSource, oldDestination, newSource, newDestination] =
    changed.timetable;

  assert.deepEqual(oldSource, { ...source, until: "2030-01-13" });
  assert.deepEqual(oldDestination, { ...destination, until: "2030-01-13" });
  assert.deepEqual(newSource, { ...source, from: date, students: ["S002"] });
  assert.deepEqual(newDestination, {
    ...destination,
    from: date,
    students: ["S003", "S001"],
  });
});

test("a dated transfer preserves unrelated marks and notes and keeps the arrival unmarked", () => {
  const [from, to] = lessons(data, date, date);
  const sourceLesson = {
    ...from,
    attendance: { S001: "出席", S002: "缺席" } as const,
    notes: "來源備註",
  };
  const destinationLesson = {
    ...to,
    attendance: { S003: "學生請假" } as const,
    notes: "目的地備註",
  };
  const withSavedLessons = applyChange(
    applyChange(data, { kind: "lesson", value: sourceLesson }),
    { kind: "lesson", value: destinationLesson }
  );
  const changed = applyChange(
    withSavedLessons,
    lessonTransfer(sourceLesson, destinationLesson, data.students[0])
  );
  const [savedSource, savedDestination] = changed.lessons;

  assert.deepEqual(savedSource.attendance, { S002: "缺席" });
  assert.deepEqual(savedDestination.attendance, {
    S003: "學生請假",
    S001: null,
  });
  assert.equal(
    savedSource.notes,
    "來源備註\n學生 小明 單次調往 17:00 課堂 B。"
  );
  assert.equal(
    savedDestination.notes,
    "目的地備註\n學生 小明 單次由 16:00 課堂 A調入。"
  );
  assert.equal(hours(savedSource), 1);
  assert.equal(hours(savedDestination), null);
  assert.deepEqual(changed.timetable, data.timetable);
});

test("attendance validation distinguishes unmarked, teacher absence and actual substitute teaching", () => {
  assert.equal(attendanceError({ S001: null, S002: "出席" }, true), undefined);
  assert.equal(
    attendanceError({ S001: "老師請假", S002: null }, false),
    undefined
  );
  assert.ok(attendanceError({ S001: "老師請假" }, true));
  assert.ok(attendanceError({ S001: "老師請假", S002: "缺席" }, false));
});
