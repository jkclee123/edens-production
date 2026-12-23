import type { Data, Slot } from "../lib/cdf/types";

export const emptyCdfData: Data = {
  students: [],
  teachers: [],
  timetable: [],
  lessons: [],
  historical_hours: [],
  historical_attendance: [],
};

const dayMs = 86_400_000;
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dayOfWeek = (timestamp: number) => new Date(timestamp).getUTCDay();
const dateString = (timestamp: number) =>
  new Date(timestamp).toISOString().slice(0, 10);

function excludeDates(slot: Slot, dates: number[]): Slot[] {
  const start = Date.parse(slot.from);
  let from = start;
  const until = Date.parse(slot.until ?? "9999-12-31");
  const weekday = weekdays.indexOf(slot.day);
  const segments: Slot[] = [];

  function firstOccurrence() {
    return from + ((weekday - dayOfWeek(from) + 7) % 7) * dayMs;
  }

  for (const date of dates) {
    if (date < from || date > until || dayOfWeek(date) !== weekday) continue;
    if (firstOccurrence() < date) {
      segments.push({
        ...slot,
        from: dateString(from),
        until: dateString(date - dayMs),
      });
    }
    from = date + dayMs;
  }

  // Keep untouched periods as stored, even if the date range contains no
  // occurrence. Clipped periods only need to contain the remaining lessons.
  if (from === start) return [slot];
  if (firstOccurrence() <= until) {
    segments.push({ ...slot, from: dateString(from) });
  }
  return segments;
}

export function filterCdfForTeacher(data: Data, teacherId: string): Data {
  const teacher = data.teachers.find(({ id }) => id === teacherId);
  if (!teacher) return emptyCdfData;

  const foreignDates = new Map<string, number[]>();
  const lessons: Data["lessons"] = [];
  for (const lesson of data.lessons) {
    if ((lesson.actual_teacher ?? lesson.scheduled_teacher) !== teacherId) {
      const dates = foreignDates.get(lesson.class_id) ?? [];
      dates.push(Date.parse(lesson.date));
      foreignDates.set(lesson.class_id, dates);
      continue;
    }

    // Free-text notes may identify people or classes outside this view.
    const {
      id,
      date,
      class_id,
      subject,
      start,
      end,
      actual_teacher,
      attendance,
      cancelled,
      planned,
    } = lesson;
    lessons.push({
      id,
      date,
      class_id,
      subject,
      start,
      end,
      scheduled_teacher: teacherId,
      ...(lesson.scheduled_teacher !== teacherId && { isSubstitute: true }),
      attendance,
      cancelled,
      ...(actual_teacher !== undefined && { actual_teacher }),
      ...(planned !== undefined && { planned }),
    });
  }

  for (const dates of foreignDates.values()) dates.sort((a, b) => a - b);
  // The recurring engine would recreate a hidden saved lesson unless the
  // viewer's slot also skips its date.
  const timetable = data.timetable
    .filter(({ teacher }) => teacher === teacherId)
    .flatMap((slot) =>
      excludeDates(slot, foreignDates.get(slot.class_id) ?? [])
    );
  const studentIds = new Set(timetable.flatMap(({ students }) => students));
  for (const { attendance } of lessons)
    for (const id of Object.keys(attendance)) studentIds.add(id);

  const historicalAttendance: Data["historical_attendance"] = [];
  for (const row of data.historical_attendance) {
    // Imported daily marks only identify the teacher for teacher absences.
    const ids = Object.keys(row.absent_teachers ?? {}).filter(
      (id) =>
        studentIds.has(id) &&
        row.absent_teachers?.[id] === teacherId &&
        row.attendance[id] === "老師請假"
    );
    if (ids.length) {
      historicalAttendance.push({
        date: row.date,
        attendance: Object.fromEntries(ids.map((id) => [id, "老師請假"])),
        absent_teachers: Object.fromEntries(ids.map((id) => [id, teacherId])),
      });
    }
  }

  return {
    students: data.students
      .filter(({ id }) => studentIds.has(id))
      .map(({ id, name, grade, active }) => ({ id, name, grade, active })),
    teachers: [teacher],
    timetable,
    lessons,
    historical_hours: data.historical_hours.filter(
      ({ teacher_id }) => teacher_id === teacherId
    ),
    historical_attendance: historicalAttendance,
  };
}
