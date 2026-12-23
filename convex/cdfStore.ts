import { convexToJson, type Value } from "convex/values";
import { firstSlotEditDate } from "../lib/cdf/changes";
import type { Change, Data, DataDelta, Weekday } from "../lib/cdf/types";
import type { Doc } from "./_generated/dataModel";
import type { DatabaseReader, DatabaseWriter } from "./_generated/server";

type Rows = {
  students: Doc<"cdfStudents">[];
  teachers: Doc<"cdfTeachers">[];
  timetable: Doc<"cdfTimetable">[];
  lessons: Doc<"cdfLessons">[];
  historical_hours: Doc<"cdfHistoricalHours">[];
  historical_attendance: Doc<"cdfHistoricalAttendance">[];
};

function valuesFrom(rows: Rows): Data {
  return {
    students: rows.students.map(({ value }) => value),
    teachers: rows.teachers.map(({ value }) => value),
    timetable: rows.timetable.map(({ value }) => value),
    lessons: rows.lessons.map(({ value }) => value),
    historical_hours: rows.historical_hours.map(({ value }) => value),
    historical_attendance: rows.historical_attendance.map(({ value }) => value),
  };
}

export async function loadCdfData(db: DatabaseReader) {
  const [
    students,
    teachers,
    timetable,
    lessons,
    historical_hours,
    historical_attendance,
  ] = await Promise.all([
    db.query("cdfStudents").withIndex("by_position").collect(),
    db.query("cdfTeachers").withIndex("by_position").collect(),
    db.query("cdfTimetable").withIndex("by_position").collect(),
    db.query("cdfLessons").withIndex("by_position").collect(),
    db.query("cdfHistoricalHours").withIndex("by_position").collect(),
    db.query("cdfHistoricalAttendance").withIndex("by_position").collect(),
  ]);
  const rows = {
    students,
    teachers,
    timetable,
    lessons,
    historical_hours,
    historical_attendance,
  };
  return { data: valuesFrom(rows), rows };
}

export async function loadCdf(db: DatabaseReader) {
  const [state, loaded] = await Promise.all([
    db.query("cdfState").unique(),
    loadCdfData(db),
  ]);
  return { state, ...loaded };
}

const weekdays: Weekday[] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export async function loadCdfForChange(db: DatabaseReader, change: Change) {
  const rows: Rows = {
    students: [],
    teachers: [],
    timetable: [],
    lessons: [],
    historical_hours: [],
    historical_attendance: [],
  };
  switch (change.kind) {
    case "student":
      rows.students = await db
        .query("cdfStudents")
        .withIndex("by_person_id", (q) => q.eq("value.id", change.value.id))
        .collect();
      break;
    case "teacher":
      rows.teachers = await db
        .query("cdfTeachers")
        .withIndex("by_person_id", (q) => q.eq("value.id", change.value.id))
        .collect();
      break;
    case "lesson":
    case "transfer":
      return loadCdfForLessonDate(db, change.value.date);
    case "slot":
    case "slots": {
      const from = firstSlotEditDate(change);
      [rows.students, rows.teachers, rows.timetable, rows.lessons] =
        await Promise.all([
          db.query("cdfStudents").withIndex("by_position").collect(),
          db.query("cdfTeachers").withIndex("by_position").collect(),
          db.query("cdfTimetable").withIndex("by_position").collect(),
          db
            .query("cdfLessons")
            .withIndex("by_date_position", (q) => q.gte("value.date", from))
            .collect(),
        ]);
      break;
    }
  }

  return { data: valuesFrom(rows), rows };
}

export async function loadCdfForLessonDate(db: DatabaseReader, date: string) {
  const weekday = weekdays[new Date(date).getUTCDay()];
  const [students, teachers, timetable, lessons, historical_hours] =
    await Promise.all([
      db.query("cdfStudents").withIndex("by_position").collect(),
      db.query("cdfTeachers").withIndex("by_position").collect(),
      weekday && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? db
            .query("cdfTimetable")
            .withIndex("by_day_position", (q) => q.eq("value.day", weekday))
            .collect()
        : [],
      db
        .query("cdfLessons")
        .withIndex("by_date_position", (q) => q.eq("value.date", date))
        .collect(),
      db
        .query("cdfHistoricalHours")
        .withIndex("by_date_position", (q) => q.eq("value.date", date))
        .collect(),
    ]);
  const rows = {
    students,
    teachers,
    timetable,
    lessons,
    historical_hours,
    historical_attendance: [],
  };
  return { data: valuesFrom(rows), rows };
}

type Positioned<T> = { position: number; value: T };

function positioned<T>(rows: Positioned<T>[]): Positioned<T>[] {
  return rows
    .map(({ position, value }) => ({ position, value }))
    .sort((a, b) => a.position - b.position);
}

export async function loadCdfDelta(
  db: DatabaseReader,
  revision: number
): Promise<DataDelta> {
  const [students, teachers, timetable, lessons, historical_hours] =
    await Promise.all([
      db
        .query("cdfStudents")
        .withIndex("by_changed_revision", (q) =>
          q.gt("changedRevision", revision)
        )
        .collect(),
      db
        .query("cdfTeachers")
        .withIndex("by_changed_revision", (q) =>
          q.gt("changedRevision", revision)
        )
        .collect(),
      db
        .query("cdfTimetable")
        .withIndex("by_changed_revision", (q) =>
          q.gt("changedRevision", revision)
        )
        .collect(),
      db
        .query("cdfLessons")
        .withIndex("by_changed_revision", (q) =>
          q.gt("changedRevision", revision)
        )
        .collect(),
      db
        .query("cdfHistoricalHours")
        .withIndex("by_changed_revision", (q) =>
          q.gt("changedRevision", revision)
        )
        .collect(),
    ]);
  const delta: DataDelta = {};
  if (students.length) delta.students = positioned(students);
  if (teachers.length) delta.teachers = positioned(teachers);
  if (timetable.length) delta.timetable = positioned(timetable);
  if (lessons.length) delta.lessons = positioned(lessons);
  if (historical_hours.length)
    delta.historical_hours = positioned(historical_hours);
  return delta;
}

type WriteRow<T> = Positioned<T> & { changedRevision?: number };

async function writeRows<T extends Value, Id>(
  previous: (Positioned<T> & { _id: Id })[],
  values: T[],
  last: () => Promise<{ position: number } | null>,
  insert: (row: WriteRow<T>) => Promise<unknown>,
  update: (id: Id, row: WriteRow<T>) => Promise<unknown>,
  revision?: number
) {
  // Changes edit existing rows in place or append new rows. They never delete or reorder records.
  if (values.length < previous.length)
    throw new Error("Cannot remove CDF records.");

  const version = revision === undefined ? {} : { changedRevision: revision };
  for (const [index, prior] of previous.entries()) {
    const value = values[index];
    if (
      prior.value !== value &&
      JSON.stringify(convexToJson(prior.value)) !==
        JSON.stringify(convexToJson(value))
    ) {
      await update(prior._id, { position: prior.position, value, ...version });
    }
  }

  if (values.length > previous.length) {
    let position = ((await last())?.position ?? -1) + 1;
    for (const value of values.slice(previous.length)) {
      await insert({ position, value, ...version });
      position += 1;
    }
  }
}

export async function writeCdf(
  db: DatabaseWriter,
  rows: Rows,
  data: Data,
  revision?: number
) {
  await writeRows(
    rows.students,
    data.students,
    () =>
      db.query("cdfStudents").withIndex("by_position").order("desc").first(),
    (row) => db.insert("cdfStudents", row),
    (id, row) => db.replace("cdfStudents", id, row),
    revision
  );
  await writeRows(
    rows.teachers,
    data.teachers,
    () =>
      db.query("cdfTeachers").withIndex("by_position").order("desc").first(),
    (row) => db.insert("cdfTeachers", row),
    (id, row) => db.replace("cdfTeachers", id, row),
    revision
  );
  await writeRows(
    rows.timetable,
    data.timetable,
    () =>
      db.query("cdfTimetable").withIndex("by_position").order("desc").first(),
    (row) => db.insert("cdfTimetable", row),
    (id, row) => db.replace("cdfTimetable", id, row),
    revision
  );
  await writeRows(
    rows.lessons,
    data.lessons,
    () => db.query("cdfLessons").withIndex("by_position").order("desc").first(),
    (row) => db.insert("cdfLessons", row),
    (id, row) => db.replace("cdfLessons", id, row),
    revision
  );
  await writeRows(
    rows.historical_hours,
    data.historical_hours,
    () =>
      db
        .query("cdfHistoricalHours")
        .withIndex("by_position")
        .order("desc")
        .first(),
    (row) => db.insert("cdfHistoricalHours", row),
    (id, row) => db.replace("cdfHistoricalHours", id, row),
    revision
  );
  await writeRows(
    rows.historical_attendance,
    data.historical_attendance,
    () =>
      db
        .query("cdfHistoricalAttendance")
        .withIndex("by_position")
        .order("desc")
        .first(),
    ({ position, value }) =>
      db.insert("cdfHistoricalAttendance", { position, value }),
    (id, { position, value }) =>
      db.replace("cdfHistoricalAttendance", id, { position, value })
  );
}
