import type { D1Database } from "@cloudflare/workers-types";
import { applyChange } from "@/lib/cdf/changes";
import { attendanceProblems, lessons } from "@/lib/cdf/engine.js";
import { CDF_OWNER_EMAIL } from "@/lib/cdf/editor";
import type { Change, Data, Status } from "@/lib/cdf/types";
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
    kind: change.kind,
    targets: changedRecords(change),
    at,
    trackDelta: true,
    guard,
    writes: (prepare) =>
      writeCdf(prepare, current.rows, data, revision + 1, at),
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

export async function recordAttendance(
  db: D1Database,
  email: string,
  revision: string,
  date: string,
  lessonId: string,
  attendance: Record<string, Status>
) {
  requireAttendanceRevision(await loadContext(db, email), email, revision);

  const parsedDate = new Date(date);
  const classId = lessonId.slice(date.length + 1);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(parsedDate.valueOf()) ||
    parsedDate.toISOString().slice(0, 10) !== date ||
    !classId ||
    classId.trim() !== classId ||
    classId.includes(":") ||
    !lessonId.startsWith(`${date}:`)
  ) {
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
