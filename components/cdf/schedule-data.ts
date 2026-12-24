import { closureStatus, week as weekLessons } from "@/lib/cdf/engine";
import type { Data, Lesson } from "@/lib/cdf/types";
import {
  isSubstitute,
  scheduleTeacher,
  studentName,
  teacherName,
} from "./view-data";

export type ScheduleLesson = {
  lesson: Lesson;
  status?: "已取消" | "假期" | "天氣" | "老師請假";
  substitute: boolean;
  students: string[];
  moreStudents: number;
};

export type TeacherWeek = {
  id: string;
  name: string;
  colorIndex: number;
  active: number;
  cancelled: number;
  lessonsByDate: Map<string, ScheduleLesson[]>;
};

export function scheduleRows(data: Data, week: string, filter: string) {
  const teacherOrder = new Set([
    ...data.timetable.map((slot) => slot.teacher),
    ...data.teachers.map((teacher) => teacher.id),
  ]);
  const rows = new Map<string, TeacherWeek>();

  // The engine returns lessons in date and start-time order, including saved
  // lessons on dates where holidays suppress fixed lessons.
  for (const lesson of weekLessons(data, week)) {
    const { teacherId, teacherAbsent } = scheduleTeacher(lesson);
    teacherOrder.add(teacherId);
    if (filter && teacherId !== filter) continue;
    let row = rows.get(teacherId);
    if (!row) {
      row = {
        id: teacherId,
        name: teacherName(data, teacherId),
        colorIndex: 0,
        active: 0,
        cancelled: 0,
        lessonsByDate: new Map(),
      };
      rows.set(teacherId, row);
    }
    const closure = closureStatus(lesson);
    if (lesson.cancelled) row.cancelled++;
    else if (!closure && !teacherAbsent) row.active++;

    const studentIds = Object.keys(lesson.attendance);
    const entry: ScheduleLesson = {
      lesson,
      status: lesson.cancelled
        ? "已取消"
        : (closure ?? (teacherAbsent ? "老師請假" : undefined)),
      substitute: !teacherAbsent && isSubstitute(lesson),
      students: studentIds.slice(0, 2).map((id) => studentName(data, id)),
      moreStudents: Math.max(0, studentIds.length - 2),
    };
    const entries = row.lessonsByDate.get(lesson.date);
    if (entries) entries.push(entry);
    else row.lessonsByDate.set(lesson.date, [entry]);
  }

  return [...teacherOrder].flatMap((id, colorIndex) => {
    const row = rows.get(id);
    return row ? [{ ...row, colorIndex }] : [];
  });
}
