import type { Data, HistoricalHours, Lesson } from "./types";

export type Total = HistoricalHours & { source: "lesson" | "historical" };

export function validate(data: unknown, options?: {
  changedLessonIds?: ReadonlySet<string>;
  timetableFrom?: string;
}): string[];
export function week(data: Data, mondayISO: string): Lesson[];
export function lessons(data: Data, fromISO: string, untilISO: string): Lesson[];
export function hours(lesson: Pick<Lesson, "cancelled" | "attendance">): number | null;
export function totals(data: Data, month: string): Total[];
export function supersedeHistoricalHours(before: Data, after: Data, date: string): HistoricalHours[];
export function today(now?: Date): string;
