export type ClosureStatus = "假期" | "天氣";
export type Status = "出席" | "缺席" | "學生請假" | "老師請假" | ClosureStatus | null;

export type Weekday = "Sun" | "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat";

export type Student = {
  id: string;
  name: string;
  grade: string;
  active: boolean;
  original_schedule?: Record<string, string>;
};

export type Teacher = {
  id: string;
  name: string;
  active: boolean;
};

export type Slot = {
  class_id: string;
  day: Weekday;
  start: string;
  end: string;
  subject: string;
  teacher: string;
  students: string[];
  from: string;
  until: string | null;
};

export type Lesson = {
  id: string;
  date: string;
  class_id: string;
  subject: string;
  start: string;
  end: string;
  scheduled_teacher: string;
  actual_teacher?: string | null;
  // Teacher-scoped reads redact the original teacher on substitute lessons.
  isSubstitute?: boolean;
  attendance: Record<string, Status>;
  notes?: string;
  cancelled: boolean;
  planned?: boolean;
};

export type HistoricalHours = {
  teacher_id: string;
  date: string;
  hours: number;
  superseded?: boolean;
};

export type HistoricalAttendance = {
  date: string;
  attendance: Record<string, string | null>;
  absent_teachers?: Record<string, string>;
};

export type Data = {
  students: Student[];
  teachers: Teacher[];
  timetable: Slot[];
  lessons: Lesson[];
  historical_hours: HistoricalHours[];
  historical_attendance: HistoricalAttendance[];
};

// CDF rows keep their original positions across edits. New rows append.
export type DataDelta = {
  [Table in keyof Data]?: { position: number; value: Data[Table][number] }[];
};

type SlotEdit = { value: Slot; originalFrom?: string };

export type Change =
  | { kind: "student"; value: Student }
  | { kind: "teacher"; value: Teacher }
  | { kind: "lesson"; value: Lesson }
  | ({ kind: "slot" } & SlotEdit)
  | { kind: "transfer"; value: Lesson; destination: Lesson }
  | { kind: "slots"; values: SlotEdit[] };
