import { hours } from "@/lib/cdf/engine";
import type { Data, Lesson, Slot } from "@/lib/cdf/types";

export const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
export const slotDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const attendanceStatuses = [
  "出席",
  "缺席",
  "學生請假",
  "老師請假",
  "已取消",
];

export function shiftDate(date: string, offset: number) {
  const time = new Date(`${date}T00:00:00Z`);
  time.setUTCDate(time.getUTCDate() + offset);
  return time.toISOString().slice(0, 10);
}

export function shiftMonth(month: string, offset: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function dayIndex(date: string) {
  return (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
}

export function monday(date: string) {
  return shiftDate(date, -dayIndex(date));
}

export function isDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    shiftDate(value, 0) === value
  );
}

export function monthDates(month: string) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1, 0);
  const lastDay = date.getUTCDate();
  return Array.from(
    { length: lastDay },
    (_, index) => `${month}-${String(index + 1).padStart(2, "0")}`
  );
}

export function displayMonth(value: string) {
  return `${Number(value.slice(0, 4))} 年 ${Number(value.slice(5, 7))} 月`;
}

export function displayDate(value: string, year = false) {
  return `${year ? `${Number(value.slice(0, 4))}年` : ""}${Number(value.slice(5, 7))}月${Number(value.slice(8, 10))}日`;
}

const formatter = new Intl.NumberFormat("zh-HK", { maximumFractionDigits: 4 });
export const formatNumber = (value: number) => formatter.format(value);
export const lessonTime = ({ start, end }: Pick<Lesson, "start" | "end">) =>
  `${start}–${end}`;
export const actualTeacher = (lesson: Lesson) =>
  lesson.actual_teacher ?? lesson.scheduled_teacher;
export const isSubstitute = (lesson: Lesson) =>
  actualTeacher(lesson) !== lesson.scheduled_teacher;

export function teacherName(data: Pick<Data, "teachers">, id: string | null) {
  return id
    ? (data.teachers.find((teacher) => teacher.id === id)?.name ?? "未知教師")
    : "未分配";
}

export function studentName(data: Pick<Data, "students">, id: string) {
  return data.students.find((student) => student.id === id)?.name ?? "未知學生";
}

export function displayLessonNotes(
  notes: string,
  data: Pick<Data, "students">
) {
  // Older automatic transfer notes stored IDs as part of their text.
  return notes.replace(
    /^學生 (S\d+) (單次調往|單次由) (\d{2}:\d{2} .*)（C\d+）(調入)?。$/gm,
    (_, id: string, direction: string, lesson: string, arrival?: string) =>
      `學生 ${studentName(data, id)} ${direction} ${lesson}${arrival ?? ""}。`
  );
}

export function matches(
  person: { name: string; id: string; grade?: string },
  filter: string
) {
  return [person.name, person.id, person.grade]
    .join(" ")
    .toLocaleLowerCase()
    .includes(filter.trim().toLocaleLowerCase());
}

// The CDF API includes internal class and roster IDs in time clash messages.
export function displaySaveError(data: Data, message: string) {
  const clash =
    /^(?:(\d{4}-\d{2}-\d{2}) )?課堂 \S+ 和 \S+ 時間重疊，請檢查(.+) 的安排。$/.exec(
      message
    );
  if (!clash) return message;
  const [, date, people] = clash;
  const names = people.split(", ").map((entry) => {
    const [role, id] = entry.split(" ");
    const roster = role === "教師" ? data.teachers : data.students;
    return roster.find((item) => item.id === id)?.name ?? role;
  });
  return `${date ? date + " " : ""}課堂時間重疊，請檢查${names.join("、")}的安排。`;
}

export function orderedTeachers(data: Data) {
  const roster = new Set(data.timetable.map((slot) => slot.teacher));
  return [...data.teachers].sort(
    (a, b) =>
      Number(roster.has(b.id)) - Number(roster.has(a.id)) ||
      Number(b.active) - Number(a.active) ||
      a.name.localeCompare(b.name, "zh-Hant-HK", { numeric: true })
  );
}

export function recurringSlot(data: Data, lesson: Lesson): Slot | undefined {
  return data.timetable.find(
    (slot) =>
      slot.class_id === lesson.class_id &&
      slot.from <= lesson.date &&
      (!slot.until || lesson.date <= slot.until) &&
      slotDays[dayIndex(lesson.date)] === slot.day
  );
}

export type AttendanceItem = {
  status: string | null;
  lesson?: Lesson;
  historical?: boolean;
  absentTeacher?: string;
};

export function attendanceIndex(
  data: Data,
  dates: string[],
  lessons: Lesson[],
  statusFilter = ""
) {
  const dateSet = new Set(dates);
  const index = new Map<string, Map<string, AttendanceItem[]>>();

  function itemsFor(id: string, date: string) {
    if (!index.has(id)) index.set(id, new Map());
    const byDay = index.get(id)!;
    if (!byDay.has(date)) byDay.set(date, []);
    return byDay.get(date)!;
  }

  for (const lesson of lessons) {
    if (!dateSet.has(lesson.date)) continue;
    for (const [id, status] of Object.entries(lesson.attendance)) {
      itemsFor(id, lesson.date).push({
        status: lesson.cancelled ? "已取消" : status,
        lesson,
      });
    }
  }
  for (const row of data.historical_attendance) {
    if (!dateSet.has(row.date)) continue;
    for (const [id, status] of Object.entries(row.attendance)) {
      if (!status?.trim() || status === "待記錄") continue;
      const items = itemsFor(id, row.date);
      const absentTeacher = row.absent_teachers?.[id];
      const matches =
        status === "老師請假" && absentTeacher
          ? items.filter(
              (item) => item.lesson?.scheduled_teacher === absentTeacher
            )
          : [];
      if (matches.length === 1 && !matches[0].status) {
        Object.assign(matches[0], { status, historical: true });
      } else {
        items.push({ status, absentTeacher });
      }
    }
  }

  for (const [id, byDay] of index) {
    for (const [date, items] of byDay) {
      if (
        !items.some(
          (item) =>
            item.status && (!statusFilter || item.status === statusFilter)
        )
      ) {
        byDay.delete(date);
        continue;
      }
      const unresolved = items.some((item) => !item.lesson);
      byDay.set(
        date,
        items
          .filter(
            (item) =>
              !statusFilter || !item.status || item.status === statusFilter
          )
          .map((item) =>
            item.status
              ? item
              : { ...item, status: unresolved ? "未核實" : "待記錄" }
          )
      );
    }
    if (!byDay.size) index.delete(id);
  }
  return index;
}

export function attendanceTeacher(
  item: AttendanceItem,
  name: (id: string | null) => string
) {
  const { lesson, status, absentTeacher } = item;
  if (!lesson) return absentTeacher ? name(absentTeacher) : "";
  const scheduled = name(lesson.scheduled_teacher);
  if (status === "老師請假") return scheduled;
  if (status === "未核實" || lesson.planned) return `原定 ${scheduled}`;
  return name(actualTeacher(lesson));
}

export function creditedLessons(data: Data, month: string, teacherId: string) {
  return data.lessons.filter(
    (lesson) =>
      lesson.date.startsWith(`${month}-`) &&
      actualTeacher(lesson) === teacherId &&
      (hours(lesson) ?? 0) > 0
  );
}
