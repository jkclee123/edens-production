import type { Data } from "../lib/cdf/types";
import type { DatabaseReader, DatabaseWriter } from "./_generated/server";

export async function loadCdf(db: DatabaseReader) {
  const [state, students, teachers, timetable, lessons, historical_hours, historical_attendance] =
    await Promise.all([
      db.query("cdfState").unique(),
      db.query("cdfStudents").withIndex("by_position").collect(),
      db.query("cdfTeachers").withIndex("by_position").collect(),
      db.query("cdfTimetable").withIndex("by_position").collect(),
      db.query("cdfLessons").withIndex("by_position").collect(),
      db.query("cdfHistoricalHours").withIndex("by_position").collect(),
      db.query("cdfHistoricalAttendance").withIndex("by_position").collect(),
    ]);
  const data: Data = {
    students: students.map(({ value }) => value),
    teachers: teachers.map(({ value }) => value),
    timetable: timetable.map(({ value }) => value),
    lessons: lessons.map(({ value }) => value),
    historical_hours: historical_hours.map(({ value }) => value),
    historical_attendance: historical_attendance.map(({ value }) => value),
  };
  return { state, data, rows: { students, teachers, timetable, lessons, historical_hours, historical_attendance } };
}

async function writeRows<T, Id>(
  previous: { _id: Id; value: T }[],
  values: T[],
  insert: (row: { value: T; position: number }) => Promise<unknown>,
  update: (id: Id, row: { value: T; position: number }) => Promise<unknown>,
) {
  // Changes edit existing rows in place or append new rows. They never delete or reorder records.
  if (values.length < previous.length) throw new Error("Cannot remove CDF records.");

  for (const [position, value] of values.entries()) {
    const prior = previous[position];
    if (!prior) await insert({ position, value });
    else if (prior.value !== value) await update(prior._id, { position, value });
  }
}

export async function writeCdf(
  db: DatabaseWriter,
  rows: Awaited<ReturnType<typeof loadCdf>>["rows"],
  data: Data,
) {
  await writeRows(rows.students, data.students,
    (row) => db.insert("cdfStudents", row),
    (id, row) => db.replace("cdfStudents", id, row));
  await writeRows(rows.teachers, data.teachers,
    (row) => db.insert("cdfTeachers", row),
    (id, row) => db.replace("cdfTeachers", id, row));
  await writeRows(rows.timetable, data.timetable,
    (row) => db.insert("cdfTimetable", row),
    (id, row) => db.replace("cdfTimetable", id, row));
  await writeRows(rows.lessons, data.lessons,
    (row) => db.insert("cdfLessons", row),
    (id, row) => db.replace("cdfLessons", id, row));
  await writeRows(rows.historical_hours, data.historical_hours,
    (row) => db.insert("cdfHistoricalHours", row),
    (id, row) => db.replace("cdfHistoricalHours", id, row));
  await writeRows(rows.historical_attendance, data.historical_attendance,
    (row) => db.insert("cdfHistoricalAttendance", row),
    (id, row) => db.replace("cdfHistoricalAttendance", id, row));
}
