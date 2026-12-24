import type { ClosureStatus, Data, HistoricalHours, Lesson } from "./types";

export type Total = HistoricalHours & { source: "lesson" | "historical" };

export function validate(data: unknown, options?: {
  changedLessonIds?: ReadonlySet<string>;
  timetableFrom?: string;
}): string[];
export function week(data: Data, mondayISO: string): Lesson[];
export function lessons(data: Data, fromISO: string, untilISO: string): Lesson[];
export function hours(lesson: Pick<Lesson, "cancelled" | "attendance" | "date">): number | null;
export function closureStatus(lesson: Pick<Lesson, "date" | "attendance">): ClosureStatus | undefined;
type AttendanceProblem = { diagnostic: string; message: string };
export const attendanceProblems: Record<"closurePaid" | "teacherAbsencePaid" | "teacherAbsenceSubstitute", AttendanceProblem>;
export function attendanceProblem(attendance: Lesson["attendance"], hasSubstitute: boolean): AttendanceProblem | undefined;
export function totals(data: Data, month: string): Total[];
export function supersedeHistoricalHours(before: Data, after: Data, date: string): HistoricalHours[];
export function today(now?: Date): string;
