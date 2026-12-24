import { lessons } from "@/lib/cdf/engine";
import { FIRST_RETAINED_DATE } from "@/lib/cdf/changes";
import type { Data, DataDelta, Lesson } from "@/lib/cdf/types";
import type { DetailTarget } from "./details";
import { actualTeacher, attendanceIndex } from "./view-data";

type EditorSnapshot = { data: Data; revision: number; canEdit: true };
type ViewerSnapshot = { data: Data; revision: string; canEdit: false };

export type Snapshot = EditorSnapshot | ViewerSnapshot;

export type SnapshotResponse =
  Snapshot | { revision: number; canEdit: boolean; delta: DataDelta };

export function resolveSnapshot(
  known: Snapshot | null,
  response: SnapshotResponse
): Snapshot {
  if ("data" in response) return response;
  if (!known?.canEdit || !response.canEdit) {
    throw new Error("CDF delta requires an editor snapshot");
  }

  const { revision, delta } = response;
  const previous = known.data;
  let data = previous;
  function applyTable<Table extends keyof Data>(table: Table) {
    const updates = delta[table];
    if (!updates?.length) return;
    if (data === previous) data = { ...data };
    const rows = data[table].slice();
    for (const { position, value } of updates) rows[position] = value;
    data[table] = rows as Data[Table];
  }
  (Object.keys(delta) as (keyof Data)[]).forEach(applyTable);
  return { revision, canEdit: true, data };
}

export function canRecordAttendance(data: Data, lesson: Lesson) {
  return (
    !lesson.cancelled &&
    lesson.date >= FIRST_RETAINED_DATE &&
    actualTeacher(lesson) === data.teachers[0]?.id &&
    Object.keys(lesson.attendance).length > 0
  );
}

export function resolveViewerDetail(
  snapshot: ViewerSnapshot,
  previous: Snapshot,
  target: DetailTarget
): DetailTarget | null {
  const teacher = snapshot.data.teachers[0];
  if (
    previous.canEdit ||
    !teacher ||
    teacher.id !== previous.data.teachers[0]?.id
  ) {
    return null;
  }
  if (snapshot === previous || target.kind === "day") return target;

  const date = target.kind === "lesson" ? target.lesson.date : target.date;
  const records = lessons(snapshot.data, date, date);
  if (target.kind === "lesson") {
    const lesson = records.find(({ id }) => id === target.lesson.id);
    return lesson ? { kind: "lesson", lesson } : null;
  }

  const student = snapshot.data.students.find(
    ({ id }) => id === target.student.id
  );
  if (!student) return null;
  const items = attendanceIndex(snapshot.data, [date], records, {
    teacherId: teacher.id,
    includePending: !target.lessonId,
  })
    .get(student.id)
    ?.get(date)
    ?.filter(({ lesson }) => !target.lessonId || lesson.id === target.lessonId);
  return items?.length ? { ...target, student, items } : null;
}
