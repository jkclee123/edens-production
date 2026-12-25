import { closureStatus, hours } from "@/lib/cdf/engine";
import type { Data, Lesson, Student } from "@/lib/cdf/types";

export const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
export const slotDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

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

export function weekDates(week: string) {
  return Array.from({ length: 7 }, (_, offset) => shiftDate(week, offset));
}

export function attendanceLinkDate(dates: readonly string[]) {
  if (dates.length !== 1 || !isDate(dates[0])) return;
  const date = dates[0];
  if (date.startsWith("0000-")) return;
  const start = monday(date);
  if (
    isDate(start) &&
    !start.startsWith("0000-") &&
    isDate(shiftDate(start, 6))
  ) {
    return date;
  }
}

export function scheduleStart(timetable: Data["timetable"]) {
  const firstScheduleDate = timetable.map((slot) => slot.from).sort()[0];
  if (!firstScheduleDate) return {};
  const firstWeek = monday(firstScheduleDate);
  return {
    firstScheduleDate,
    firstFullWeek:
      firstWeek === firstScheduleDate ? firstWeek : shiftDate(firstWeek, 7),
  };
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

export function displayWeek(week: string) {
  const last = shiftDate(week, 6);
  return `${displayDate(week, true)} 至 ${displayDate(last, week.slice(0, 4) !== last.slice(0, 4))}`;
}

const formatter = new Intl.NumberFormat("zh-HK", { maximumFractionDigits: 4 });
export const formatNumber = (value: number) => formatter.format(value);
export const lessonTime = ({ start, end }: Pick<Lesson, "start" | "end">) =>
  `${start}–${end}`;
export const actualTeacher = (lesson: Lesson) =>
  lesson.actual_teacher ?? lesson.scheduled_teacher;
export const isSubstitute = (lesson: Lesson) =>
  lesson.isSubstitute === true ||
  actualTeacher(lesson) !== lesson.scheduled_teacher;

export function scheduleTeacher(lesson: Lesson) {
  const statuses = Object.values(lesson.attendance);
  const teacherAbsent =
    statuses.length > 0 && statuses.every((status) => status === "老師請假");
  return {
    teacherId: teacherAbsent ? lesson.scheduled_teacher : actualTeacher(lesson),
    teacherAbsent,
  };
}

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

export type AttendanceItem = {
  status: string | null;
  lesson: Lesson;
  historical?: boolean;
};

type AttendanceIndex = Map<string, Map<string, AttendanceItem[]>>;
const teacherNameOrder = new Intl.Collator("zh-Hant-HK", { numeric: true });

export function weeklyAttendanceOrder(
  students: Student[],
  dates: string[],
  index: AttendanceIndex,
  today: string,
  name: (id: string | null) => string,
  selectedDate?: string
) {
  function rowPriority(items: AttendanceItem[] | undefined) {
    if (!items?.length) return 2;
    return items.some((item) => item.status === "待記錄") ? 0 : 1;
  }
  const explicitDate = dates.find((date) => date === selectedDate);
  const priorityDate =
    explicitDate ??
    dates.find((date) => date === today) ??
    dates.find((date) =>
      students.some(
        (student) => rowPriority(index.get(student.id)?.get(date)) === 0
      )
    ) ??
    dates[0];
  if (!priorityDate) return { priorityDate, orderedStudents: students };

  const orderedStudents = students
    .map((student) => {
      const items = index.get(student.id)?.get(priorityDate);
      return {
        student,
        priority: rowPriority(items),
        teacher:
          explicitDate && items?.length
            ? name(attendanceTeacherId(items[0]))
            : null,
      };
    })
    .sort((a, b) => {
      const byTeacher =
        a.teacher !== null && b.teacher !== null
          ? teacherNameOrder.compare(a.teacher, b.teacher)
          : 0;
      return byTeacher || a.priority - b.priority;
    })
    .map(({ student }) => student);
  return { priorityDate, orderedStudents };
}

function attendanceTeacherId({ lesson, status }: AttendanceItem) {
  return status === "老師請假" || lesson.planned
    ? lesson.scheduled_teacher
    : actualTeacher(lesson);
}

export function attendanceIndex(
  data: Data,
  dates: string[],
  lessons: Lesson[],
  {
    teacherId,
    includePending = false,
  }: {
    teacherId?: string;
    includePending?: boolean;
  } = {}
) {
  const dateSet = new Set(dates);
  const index: AttendanceIndex = new Map();

  function itemsFor(id: string, date: string) {
    if (!index.has(id)) index.set(id, new Map());
    const byDay = index.get(id)!;
    if (!byDay.has(date)) byDay.set(date, []);
    return byDay.get(date)!;
  }

  for (const lesson of lessons) {
    if (!dateSet.has(lesson.date)) continue;
    const closure = closureStatus(lesson);
    for (const [id, status] of Object.entries(lesson.attendance)) {
      itemsFor(id, lesson.date).push({
        status: lesson.cancelled ? "已取消" : status ?? closure ?? null,
        lesson,
      });
    }
  }
  for (const row of data.historical_attendance) {
    if (!dateSet.has(row.date)) continue;
    for (const [id, status] of Object.entries(row.attendance)) {
      const teacher = row.absent_teachers?.[id];
      if (status !== "老師請假" || !teacher) continue;
      const matches = index
        .get(id)
        ?.get(row.date)
        ?.filter((item) => item.lesson.scheduled_teacher === teacher);
      const item = matches?.length === 1 ? matches[0] : undefined;
      if (
        item &&
        !item.status &&
        !isSubstitute(item.lesson) &&
        !Object.values(item.lesson.attendance).some(
          (mark) => mark === "出席" || mark === "缺席"
        )
      ) {
        Object.assign(item, { status, historical: true });
      }
    }
  }

  for (const [id, byDay] of index) {
    for (const [date, items] of byDay) {
      const visible = teacherId
        ? items.filter((item) => attendanceTeacherId(item) === teacherId)
        : items;
      if (
        !visible.length ||
        (!includePending && !visible.some((item) => item.status))
      ) {
        byDay.delete(date);
        continue;
      }
      for (const item of visible) item.status ??= "待記錄";
      if (includePending) {
        visible.sort(
          (a, b) => Number(b.status === "待記錄") - Number(a.status === "待記錄")
        );
      }
      byDay.set(date, visible);
    }
    if (!byDay.size) index.delete(id);
  }
  return index;
}

export function attendanceTeacher(
  item: AttendanceItem,
  name: (id: string | null) => string
) {
  const teacher = name(attendanceTeacherId(item));
  return item.lesson.planned && item.status !== "老師請假"
    ? `原定 ${teacher}`
    : teacher;
}

export function creditedLessons(data: Data, month: string, teacherId: string) {
  return data.lessons.filter(
    (lesson) =>
      lesson.date.startsWith(`${month}-`) &&
      actualTeacher(lesson) === teacherId &&
      (hours(lesson) ?? 0) > 0
  );
}
