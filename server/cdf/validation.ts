import { z } from "zod";
import type { Change, Status } from "@/lib/cdf/types";

const attendanceMark = z
  .enum(["出席", "缺席", "學生請假", "老師請假", "假期", "天氣"])
  .nullable();
const person = z
  .object({ id: z.string(), name: z.string(), active: z.boolean() })
  .strict();

const student = person.extend({
  grade: z.string(),
  original_schedule: z.record(z.string(), z.string()).optional(),
});
const slot = z
  .object({
    class_id: z.string(),
    day: z.enum(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]),
    start: z.string(),
    end: z.string(),
    subject: z.string(),
    teacher: z.string(),
    students: z.array(z.string()),
    from: z.string(),
    until: z.string().nullable(),
  })
  .strict();
const lesson = z
  .object({
    id: z.string(),
    date: z.string(),
    class_id: z.string(),
    subject: z.string(),
    start: z.string(),
    end: z.string(),
    scheduled_teacher: z.string(),
    actual_teacher: z.string().nullable().optional(),
    attendance: z.record(z.string(), attendanceMark),
    notes: z.string().optional(),
    cancelled: z.boolean(),
    planned: z.boolean().optional(),
  })
  .strict();

const slotEdit = { value: slot, originalFrom: z.string().optional() };

export const changeSchema: z.ZodType<Change> = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("student"), value: student }).strict(),
  z.object({ kind: z.literal("teacher"), value: person }).strict(),
  z.object({ kind: z.literal("lesson"), value: lesson }).strict(),
  z.object({ kind: z.literal("slot"), ...slotEdit }).strict(),
  z
    .object({ kind: z.literal("transfer"), value: lesson, destination: lesson })
    .strict(),
  z
    .object({
      kind: z.literal("slots"),
      values: z.array(z.object(slotEdit).strict()),
    })
    .strict(),
]);

export function parseAttendance(input: unknown) {
  if (input === null || typeof input !== "object" || Array.isArray(input))
    return null;
  const entries: [string, Status][] = [];
  for (const [studentId, value] of Object.entries(input)) {
    const mark = attendanceMark.safeParse(value);
    if (!mark.success) return null;
    entries.push([studentId, mark.data]);
  }
  return Object.fromEntries(entries);
}
