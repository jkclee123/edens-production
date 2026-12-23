import { FIRST_RETAINED_DATE } from "@/lib/cdf/changes";
import type {
  Change,
  Data,
  Lesson,
  Slot,
  Status,
  Student,
} from "@/lib/cdf/types";

export const earliestDate = FIRST_RETAINED_DATE;

export const weekdayOptions = [
  { value: "Mon", label: "星期一" },
  { value: "Tue", label: "星期二" },
  { value: "Wed", label: "星期三" },
  { value: "Thu", label: "星期四" },
  { value: "Fri", label: "星期五" },
  { value: "Sat", label: "星期六" },
  { value: "Sun", label: "星期日" },
] as const;

export const statusOptions = [
  { value: "", label: "待記錄" },
  { value: "出席", label: "出席" },
  { value: "缺席", label: "缺席" },
  { value: "學生請假", label: "學生請假" },
  { value: "老師請假", label: "老師請假" },
];

export function nextId(prefix: "S" | "T" | "C", ids: string[]) {
  let greatest = 0;
  for (const id of ids) {
    if (id[0] === prefix && /^\d+$/.test(id.slice(1))) {
      greatest = Math.max(greatest, Number(id.slice(1)));
    }
  }
  return prefix + String(greatest + 1).padStart(3, "0");
}

export function newClassId(data: Pick<Data, "timetable" | "lessons">) {
  return nextId("C", [
    ...data.timetable.map((slot) => slot.class_id),
    ...data.lessons.map((lesson) => lesson.class_id),
  ]);
}

export function retainedDate(date: string) {
  return date < earliestDate ? earliestDate : date;
}

export function lessonWeekday(date: string): Slot["day"] {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekdayOptions[(weekday + 6) % 7].value;
}

export function checkTime(start: string, end: string) {
  if (start >= end) throw new Error("結束時間須在開始時間之後。");
}

export function slotEdits(
  date: string,
  studentId: string,
  source?: Slot,
  destination?: Slot
): Change {
  const values = [];
  if (source) {
    values.push({
      originalFrom: source.from,
      value: {
        ...source,
        from: date,
        students: source.students.filter((id) => id !== studentId),
      },
    });
  }
  if (destination) {
    values.push({
      originalFrom: destination.from,
      value: {
        ...destination,
        from: date,
        students: [...destination.students, studentId],
      },
    });
  }
  return { kind: "slots", values };
}

function appendNote(note: string | undefined, addition: string) {
  return note ? `${note}\n${addition}` : addition;
}

export function lessonTransfer(
  source: Lesson,
  destination: Lesson,
  student: Pick<Student, "id" | "name">
): Change {
  const attendance = { ...source.attendance };
  delete attendance[student.id];
  return {
    kind: "transfer",
    value: {
      ...source,
      attendance,
      notes: appendNote(
        source.notes,
        `學生 ${student.name} 單次調往 ${destination.start} ${destination.subject}。`
      ),
    },
    destination: {
      ...destination,
      attendance: { ...destination.attendance, [student.id]: null },
      notes: appendNote(
        destination.notes,
        `學生 ${student.name} 單次由 ${source.start} ${source.subject}調入。`
      ),
    },
  };
}

export function attendanceError(
  attendance: Record<string, Status>,
  hasSubstitute: boolean
) {
  const values = Object.values(attendance);
  if (!values.includes("老師請假")) return;
  if (hasSubstitute) return "有代課老師時，請按學生實際出席情況點名。";
  if (values.includes("出席") || values.includes("缺席")) {
    return "同一堂課不能同時記錄老師請假與學生出席或缺席。";
  }
}
