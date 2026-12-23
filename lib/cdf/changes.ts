import { lessons, supersedeHistoricalHours, validate } from "./engine.js";
import type { Change, Data, Lesson, Slot } from "./types";

export const FIRST_RETAINED_DATE = "2026-12-01";

// Splitting a version preserves its old schedule before the effective date.
// Use the same boundary when loading dated exceptions and checking clashes.
export function firstSlotEditDate(change: Extract<Change, { kind: "slot" | "slots" }>) {
  if (change.kind === "slot") return change.value.from;
  return change.values.reduce<string | undefined>((first, { value }) =>
    first === undefined || value.from < first ? value.from : first, undefined
  ) ?? FIRST_RETAINED_DATE;
}

function upsert<T extends { id: string }>(rows: T[], value: T): T[] {
  const index = rows.findIndex(({ id }) => id === value.id);
  if (index < 0) return [...rows, value];

  const next = rows.slice();
  next[index] = value;
  return next;
}

function savedLesson(value: Lesson): Lesson {
  if (value.date < FIRST_RETAINED_DATE) {
    throw new Error("The lesson date precedes the retained records.");
  }
  const lesson = { ...value };
  delete lesson.planned;
  return lesson;
}

function previousDay(date: string): string {
  const day = new Date(date);
  if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== date) {
    throw new Error("The timetable effective date is invalid.");
  }
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

function editSlot(rows: Slot[], { value, originalFrom }: {
  value: Slot;
  originalFrom?: string;
}): Slot[] {
  if (value.from < FIRST_RETAINED_DATE) {
    throw new Error("The timetable date precedes the retained records.");
  }
  if (originalFrom === undefined) return [...rows, value];

  const index = rows.findIndex((slot) =>
    slot.class_id === value.class_id && slot.from === originalFrom
  );
  if (index < 0) throw new Error("The timetable version could not be found.");

  const original = rows[index];
  if (value.from < original.from || (original.until !== null && value.from > original.until)) {
    throw new Error("The effective date must be within the original timetable version.");
  }

  const next = rows.slice();
  if (value.from === original.from) {
    next[index] = value;
  } else {
    next[index] = { ...original, until: previousDay(value.from) };
    next.push({ ...value, until: original.until });
  }
  return next;
}

function verifyTransfer(data: Data, source: Lesson, destination: Lesson) {
  if (source.date !== destination.date || source.id === destination.id ||
      source.cancelled || destination.cancelled) {
    throw new Error("A transfer requires two active classes on the same date.");
  }

  const day = lessons(data, source.date, source.date);
  const beforeSource = day.find(({ id }) => id === source.id);
  const beforeDestination = day.find(({ id }) => id === destination.id);
  if (!beforeSource || !beforeDestination || beforeSource.cancelled || beforeDestination.cancelled) {
    throw new Error("Both transfer lessons must exist and be active.");
  }

  const sourceBefore = Object.keys(beforeSource.attendance);
  const destinationBefore = Object.keys(beforeDestination.attendance);
  const sourceAfter = Object.keys(source.attendance);
  const destinationAfter = Object.keys(destination.attendance);
  const removed = sourceBefore.filter((id) => !Object.hasOwn(source.attendance, id));
  const added = destinationAfter.filter((id) => !Object.hasOwn(beforeDestination.attendance, id));

  if (removed.length !== 1 || added.length !== 1 || removed[0] !== added[0] ||
      sourceAfter.length !== sourceBefore.length - 1 ||
      destinationAfter.length !== destinationBefore.length + 1 ||
      destinationBefore.some((id) => destination.attendance[id] !== beforeDestination.attendance[id]) ||
      destination.attendance[added[0]] !== null) {
    throw new Error("A transfer must move one student and leave their destination attendance unmarked.");
  }
}

export function applyChange(data: Data, change: Change): Data {
  let next: Data;
  let editedLessons: Lesson[] | undefined;
  switch (change.kind) {
    case "student":
      next = { ...data, students: upsert(data.students, change.value) };
      break;
    case "teacher":
      next = { ...data, teachers: upsert(data.teachers, change.value) };
      break;
    case "lesson": {
      const lesson = savedLesson(change.value);
      next = { ...data, lessons: upsert(data.lessons, lesson) };
      editedLessons = [lesson];
      break;
    }
    case "slot":
      next = { ...data, timetable: editSlot(data.timetable, change) };
      break;
    case "transfer": {
      const source = savedLesson(change.value);
      const destination = savedLesson(change.destination);
      verifyTransfer(data, source, destination);
      next = { ...data, lessons: upsert(upsert(data.lessons, source), destination) };
      editedLessons = [source, destination];
      break;
    }
    case "slots":
      if (!change.values.length) throw new Error("Select at least one timetable version.");
      next = { ...data, timetable: change.values.reduce(editSlot, data.timetable) };
      break;
  }

  if (editedLessons) {
    const [{ date }] = editedLessons;
    next.historical_hours = supersedeHistoricalHours(data, next, date);
    const [problem] = validate({
      ...next,
      lessons: next.lessons.filter(lesson => lesson.date === date),
      historical_hours: next.historical_hours.filter(row => row.date === date),
      historical_attendance: [],
    }, { changedLessonIds: new Set(editedLessons.map(({ id }) => id)) });
    if (problem) throw new Error(problem);
    return next;
  }

  const [problem] = validate(next, change.kind === "slot" || change.kind === "slots"
    ? { timetableFrom: firstSlotEditDate(change) }
    : undefined);
  if (problem) throw new Error(problem);
  return next;
}
