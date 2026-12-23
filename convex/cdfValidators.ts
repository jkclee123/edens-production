import { v } from "convex/values";

const nullableString = v.union(v.string(), v.null());
const strings = v.record(v.string(), v.string());
const status = v.union(
  v.literal("出席"),
  v.literal("缺席"),
  v.literal("學生請假"),
  v.literal("老師請假"),
  v.null(),
);

const person = {
  id: v.string(),
  name: v.string(),
  active: v.boolean(),
};

export const student = v.object({
  ...person,
  grade: v.string(),
  original_schedule: v.optional(strings),
});

export const teacher = v.object(person);

export const slot = v.object({
  class_id: v.string(),
  day: v.union(
    v.literal("Sun"),
    v.literal("Mon"),
    v.literal("Tue"),
    v.literal("Wed"),
    v.literal("Thu"),
    v.literal("Fri"),
    v.literal("Sat"),
  ),
  start: v.string(),
  end: v.string(),
  subject: v.string(),
  teacher: v.string(),
  students: v.array(v.string()),
  from: v.string(),
  until: nullableString,
});

export const lesson = v.object({
  id: v.string(),
  date: v.string(),
  class_id: v.string(),
  subject: v.string(),
  start: v.string(),
  end: v.string(),
  scheduled_teacher: v.string(),
  actual_teacher: v.optional(nullableString),
  attendance: v.record(v.string(), status),
  notes: v.optional(v.string()),
  cancelled: v.boolean(),
  planned: v.optional(v.boolean()),
});

export const historicalHours = v.object({
  teacher_id: v.string(),
  date: v.string(),
  hours: v.number(),
  superseded: v.optional(v.boolean()),
});

export const historicalAttendance = v.object({
  date: v.string(),
  attendance: v.record(v.string(), nullableString),
  absent_teachers: v.optional(strings),
});

export const data = v.object({
  students: v.array(student),
  teachers: v.array(teacher),
  timetable: v.array(slot),
  lessons: v.array(lesson),
  historical_hours: v.array(historicalHours),
  historical_attendance: v.array(historicalAttendance),
});

const slotEdit = { value: slot, originalFrom: v.optional(v.string()) };

export const change = v.union(
  v.object({ kind: v.literal("student"), value: student }),
  v.object({ kind: v.literal("teacher"), value: teacher }),
  v.object({ kind: v.literal("lesson"), value: lesson }),
  v.object({ kind: v.literal("slot"), ...slotEdit }),
  v.object({ kind: v.literal("transfer"), value: lesson, destination: lesson }),
  v.object({ kind: v.literal("slots"), values: v.array(v.object(slotEdit)) }),
);
