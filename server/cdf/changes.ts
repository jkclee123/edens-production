import type { D1Database } from "@cloudflare/workers-types";
import {
  applyChange,
  applyLessonEdits,
  FIRST_RETAINED_DATE,
} from "@/lib/cdf/changes";
import {
  attendanceProblems,
  closureStatus,
  lessons,
} from "@/lib/cdf/engine.js";
import { holidayName } from "@/lib/cdf/holidays.js";
import { CDF_OWNER_EMAIL } from "@/lib/cdf/editor";
import type { Change, Data, Lesson, Status } from "@/lib/cdf/types";
import { CdfError, forbidden, notInitialized, staleRevision } from "./errors";
import {
  commitChange,
  loadCdfForChange,
  loadCdfForLessonDate,
  loadContext,
  type Context,
  writeCdf,
} from "./store";

export function accessFor(context: Context, email: string) {
  if (!context.memberId) throw forbidden();
  return {
    canEdit: email === CDF_OWNER_EMAIL || context.cdfEditor === 1,
    teacherId: context.teacherId,
  };
}

export function viewerRevision(teacherId: string | null, revision: number) {
  return `viewer:${teacherId ?? ""}:${revision}`;
}

function changedRecords(change: Change): string[] {
  switch (change.kind) {
    case "student":
    case "teacher":
    case "lesson":
      return [change.value.id];
    case "transfer":
      return [change.value.id, change.destination.id];
    case "slot":
      return [`${change.value.class_id}:${change.value.from}`];
    case "slots":
      return change.values.map(
        ({ value }) => `${value.class_id}:${value.from}`
      );
  }
}

// Validation diagnostics also power the local import tool. Give editors an
// actionable message without exposing raw database or import errors.
function closureChangeMessage(error: unknown) {
  const { diagnostic, message } = attendanceProblems.closurePaid;
  if (error instanceof Error && error.message.endsWith(diagnostic))
    return message;
}

function changeMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const conflict =
    /^Time clash(?: on (\d{4}-\d{2}-\d{2}))? between classes (\S+) and (\S+) for (.+)\.$/.exec(
      message
    );
  if (conflict) {
    const [, date, first, second, people] = conflict;
    const who = people
      .replaceAll("teacher ", "教師 ")
      .replaceAll("student ", "學生 ");
    return `${date ?? ""} 課堂 ${first} 和 ${second} 時間重疊，請檢查${who} 的安排。`.trim();
  }
  if (message.includes("overlapping timetable versions"))
    return "同一課堂的生效日期不能重疊。";
  if (message.includes("transfer"))
    return "請選擇同日兩堂未取消的課堂，調班後的點名必須留空。";
  const attendanceIssue = closureChangeMessage(error);
  if (attendanceIssue) return attendanceIssue;
  if (message.includes("teacher absence with a substitute")) {
    return "課堂已有代課老師，請移除點名中的老師請假。";
  }
  if (message.includes("teacher absence"))
    return "老師請假時不能同時記錄出席或缺席。";
  if (message.includes("Conflicting teacher hours")) {
    return "課堂與歷史工時紀錄有衝突，請檢查當天的點名及教師資料。";
  }
  if (message.includes("date")) return "請檢查日期及課堂的生效期間。";
  return "未能儲存，請檢查姓名、課堂時間、教師及學生名單。";
}

const attendanceMessage = "未能儲存，請檢查課堂及點名紀錄。";

async function persistChange(
  db: D1Database,
  context: Context,
  current: Pick<Awaited<ReturnType<typeof loadCdfForChange>>, "data" | "rows">,
  change: Change,
  email: string,
  teacherId: string | null,
  describeError: (error: unknown) => string
) {
  let data: Data;
  try {
    data = applyChange(current.data, change);
  } catch (error) {
    throw new CdfError(400, describeError(error));
  }

  return persistData(
    db,
    context,
    current.rows,
    data,
    email,
    teacherId,
    change.kind,
    changedRecords(change)
  );
}

async function persistData(
  db: D1Database,
  context: Context,
  rows: Awaited<ReturnType<typeof loadCdfForChange>>["rows"],
  data: Data,
  email: string,
  teacherId: string | null,
  kind: string,
  targets: string[]
) {
  const at = Date.now();
  const revision = context.revision!;
  const guard =
    teacherId === null
      ? {
          sql: "EXISTS (SELECT 1 FROM crewEmails WHERE normalizedEmail = ? AND (? = ? OR cdfEditor = 1))",
          args: [email, email, CDF_OWNER_EMAIL],
        }
      : {
          sql: `
        EXISTS (
          SELECT 1 FROM crewEmails JOIN cdfTeacherAssignments USING (normalizedEmail)
          WHERE crewEmails.normalizedEmail = ? AND crewEmails.cdfEditor IS NOT 1
            AND cdfTeacherAssignments.teacherId = ?
        )
      `,
          args: [email, teacherId],
        };
  const committed = await commitChange(db, {
    stateId: context.stateId!,
    revision,
    actor: email,
    kind,
    targets,
    at,
    trackDelta: true,
    guard,
    writes: (prepare) => writeCdf(prepare, rows, data, revision + 1, at),
  });
  if (!committed) {
    const access = accessFor(await loadContext(db, email), email);
    if (
      teacherId === null ? !access.canEdit : access.canEdit || !access.teacherId
    ) {
      throw forbidden();
    }
    throw staleRevision();
  }
  return revision + 1;
}

function requireEditorRevision(
  context: Context,
  email: string,
  revision: number
) {
  if (!accessFor(context, email).canEdit) throw forbidden();
  if (!context.stateId) throw notInitialized();
  if (revision !== context.revision) throw staleRevision();
}

export async function saveChange(
  db: D1Database,
  email: string,
  revision: number,
  change: Change
) {
  requireEditorRevision(await loadContext(db, email), email, revision);
  const current = await loadCdfForChange(db, change, email);
  requireEditorRevision(current.context, email, revision);
  await persistChange(
    db,
    current.context,
    current,
    change,
    email,
    null,
    changeMessage
  );
}

function requireAttendanceRevision(
  context: Context,
  email: string,
  revision: string
) {
  const { canEdit, teacherId } = accessFor(context, email);
  if (canEdit || !teacherId) throw forbidden();
  if (
    context.revision === null ||
    revision !== viewerRevision(teacherId, context.revision)
  ) {
    throw staleRevision();
  }
  return teacherId;
}

function validAttendanceDate(date: string) {
  const parsedDate = new Date(date);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(parsedDate.valueOf()) &&
    parsedDate.toISOString().slice(0, 10) === date
  );
}

function validAttendanceLessonId(date: string, lessonId: string) {
  const classId = lessonId.slice(date.length + 1);
  return (
    lessonId.startsWith(`${date}:`) &&
    classId &&
    classId.trim() === classId &&
    !classId.includes(":")
  );
}

export async function recordAttendance(
  db: D1Database,
  email: string,
  revision: string,
  date: string,
  lessonId: string,
  attendance: Record<string, Status>
) {
  requireAttendanceRevision(await loadContext(db, email), email, revision);

  if (!validAttendanceDate(date) || !validAttendanceLessonId(date, lessonId)) {
    throw new CdfError(400, attendanceMessage);
  }

  const current = await loadCdfForLessonDate(db, date, email);
  const context = current.context!;
  const teacherId = requireAttendanceRevision(context, email, revision);
  const lesson = lessons(current.data, date, date).find(
    ({ id }) => id === lessonId
  );
  if (
    !lesson ||
    lesson.cancelled ||
    (lesson.actual_teacher ?? lesson.scheduled_teacher) !== teacherId
  ) {
    throw forbidden();
  }

  const roster = Object.keys(lesson.attendance);
  if (
    !roster.length ||
    roster.length !== Object.keys(attendance).length ||
    !roster.every((id) => Object.hasOwn(attendance, id))
  ) {
    throw forbidden();
  }

  await persistChange(
    db,
    context,
    current,
    {
      kind: "lesson",
      value: {
        ...lesson,
        attendance: Object.fromEntries(
          roster.map((id) => [id, attendance[id]])
        ),
      },
    },
    email,
    teacherId,
    (error) => closureChangeMessage(error) ?? attendanceMessage
  );
}

function requireStudentAttendanceRevision(
  context: Context,
  email: string,
  revision: number | string
) {
  const { canEdit, teacherId } = accessFor(context, email);
  if (!canEdit && !teacherId) throw forbidden();
  if (!context.stateId || context.revision === null) throw notInitialized();
  const expected = canEdit
    ? context.revision
    : viewerRevision(teacherId, context.revision);
  if (revision !== expected) throw staleRevision();
  return canEdit ? null : teacherId;
}

function hasPaidMarks(lesson: Lesson) {
  return Object.values(lesson.attendance).some(
    (mark) => mark === "出席" || mark === "缺席"
  );
}

function showsHistoricalAbsence(lesson: Lesson, studentId: string) {
  return (
    !lesson.cancelled &&
    (lesson.actual_teacher ?? lesson.scheduled_teacher) ===
      lesson.scheduled_teacher &&
    lesson.attendance[studentId] === null &&
    !closureStatus(lesson) &&
    !hasPaidMarks(lesson)
  );
}

function protectHistoricalAbsences(
  historicalRows: Data["historical_attendance"],
  day: Lesson[],
  updates: Map<string, Lesson>
) {
  for (const row of historicalRows) {
    for (const [studentId, teacherId] of Object.entries(
      row.absent_teachers ?? {}
    )) {
      if (row.attendance[studentId] !== "老師請假") continue;
      const roster = day.filter(({ attendance }) =>
        Object.hasOwn(attendance, studentId)
      );
      const matches = roster.filter(
        ({ scheduled_teacher }) => scheduled_teacher === teacherId
      );
      // A dated mark can be shown only when it identifies a unique lesson.
      const scopedMatches = roster.filter(
        (lesson) =>
          (lesson.actual_teacher ?? lesson.scheduled_teacher) === teacherId
      );
      const lesson =
        matches.length === 1
          ? matches[0]
          : scopedMatches.length === 1
            ? scopedMatches[0]
            : undefined;
      if (!lesson || !showsHistoricalAbsence(lesson, studentId)) continue;
      const updated = updates.get(lesson.id);
      if (updated && !showsHistoricalAbsence(updated, studentId)) {
        throw new CdfError(400, "無法變更歷史老師請假紀錄。");
      }
    }
  }
}

export async function recordStudentAttendance(
  db: D1Database,
  email: string,
  revision: number | string,
  date: string,
  studentId: string,
  marks: Record<string, Status>
) {
  requireStudentAttendanceRevision(
    await loadContext(db, email),
    email,
    revision
  );
  const entries = Object.entries(marks);
  if (
    !validAttendanceDate(date) ||
    date < FIRST_RETAINED_DATE ||
    !entries.length ||
    entries.some(([id]) => !validAttendanceLessonId(date, id))
  ) {
    throw new CdfError(400, attendanceMessage);
  }

  const current = await loadCdfForLessonDate(db, date, email, true);
  const context = current.context!;
  const teacherId = requireStudentAttendanceRevision(context, email, revision);
  const day = lessons(current.data, date, date);
  const byId = new Map(day.map((lesson) => [lesson.id, lesson]));
  const updates = new Map<string, Lesson>();
  for (const [id, mark] of entries) {
    const lesson = byId.get(id);
    if (
      !lesson ||
      lesson.cancelled ||
      (teacherId !== null &&
        (lesson.actual_teacher ?? lesson.scheduled_teacher) !== teacherId) ||
      !Object.hasOwn(lesson.attendance, studentId)
    ) {
      throw forbidden();
    }
    const previous = lesson.attendance[studentId];
    if (previous === mark) continue;
    if (
      previous === null &&
      (closureStatus(lesson) ||
        Object.values(lesson.attendance).includes("老師請假"))
    ) {
      throw new CdfError(400, "課堂已停課或老師請假，請檢查點名紀錄。");
    }
    updates.set(id, {
      ...lesson,
      attendance: { ...lesson.attendance, [studentId]: mark },
    });
  }
  if (holidayName(date) && [...updates.values()].some(hasPaidMarks)) {
    throw new CdfError(400, attendanceProblems.closurePaid.message);
  }
  protectHistoricalAbsences(current.data.historical_attendance, day, updates);

  if (!updates.size) return revision;
  let data: Data;
  try {
    data = applyLessonEdits(current.data, [...updates.values()], date);
  } catch (error) {
    const message = teacherId === null
      ? changeMessage(error)
      : closureChangeMessage(error) ?? attendanceMessage;
    throw new CdfError(400, message);
  }
  const nextRevision = await persistData(
    db,
    context,
    current.rows,
    data,
    email,
    teacherId,
    "recordStudentAttendance",
    [...updates.keys()]
  );
  return teacherId === null
    ? nextRevision
    : viewerRevision(teacherId, nextRevision);
}
