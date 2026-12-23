import type { Data, HistoricalHours, Lesson } from "./types";

export type Total = HistoricalHours & { source: "lesson" | "historical" };

export function validate(data: unknown): string[];
export function week(data: Data, mondayISO: string): Lesson[];
export function lessons(data: Data, fromISO: string, untilISO: string): Lesson[];
export function hours(lesson: Pick<Lesson, "cancelled" | "attendance">): number | null;
export function totals(data: Data, month: string): Total[];
export function today(now?: Date): string;
