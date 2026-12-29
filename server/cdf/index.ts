import type { D1Database } from "@cloudflare/workers-types";
import { closureStatus, lessons } from "@/lib/cdf/engine.js";
import { normalizeEmail } from "@/lib/normalizeEmail";
import {
  listAssignments,
  updateAccountAccess,
  type AccountAccess,
} from "./assignments";
import {
  accessFor,
  recordAttendance,
  recordStudentAttendance,
  saveChange,
  viewerRevision,
} from "./changes";
import { CdfError } from "./errors";
import { emptyCdfData, filterCdfForTeacher } from "./privacy";
import {
  loadCdfData,
  loadCdfDelta,
  loadCdfForLessonDate,
  loadContext,
} from "./store";
import { changeSchema, parseAttendance } from "./validation";

const headers = { "Cache-Control": "private, no-store" };
const failure = (status: number, error: string) =>
  Response.json({ error }, { status, headers });
const success = (body: unknown) => Response.json(body, { headers });

async function read(db: D1Database, email: string, params: URLSearchParams) {
  const token = params.get("revision");
  const editorRevision = Number(token);
  const previouslyEditable = params.get("canEdit");
  const sameEditor =
    previouslyEditable === "true" &&
    Number.isSafeInteger(editorRevision) &&
    editorRevision > 0;
  const acceptsDelta = sameEditor && params.get("delta") === "1";
  const knownViewerRevision = previouslyEditable === "false" ? token : null;

  let context = await loadContext(db, email);
  if (
    accessFor(context, email).canEdit &&
    acceptsDelta &&
    context.revision !== null &&
    context.deltaBaseRevision !== null &&
    editorRevision >= context.deltaBaseRevision &&
    editorRevision < context.revision
  ) {
    const result = await loadCdfDelta(db, editorRevision, email);
    context = result.context;
    if (
      accessFor(context, email).canEdit &&
      context.revision !== null &&
      context.deltaBaseRevision !== null &&
      editorRevision >= context.deltaBaseRevision &&
      editorRevision < context.revision
    ) {
      return success({
        delta: result.delta,
        revision: context.revision,
        canEdit: true,
      });
    }
  }

  function snapshot(context: Awaited<ReturnType<typeof loadContext>>) {
    const { canEdit, teacherId } = accessFor(context, email);
    const revision = canEdit
      ? (context.revision ?? 0)
      : viewerRevision(teacherId, context.revision ?? 0);
    const unchanged = canEdit
      ? sameEditor && editorRevision === revision
      : knownViewerRevision === revision;
    return { canEdit, teacherId, revision, unchanged };
  }

  const scope = snapshot(context);
  if (scope.unchanged) return new Response(null, { status: 204, headers });
  if (!scope.canEdit && !scope.teacherId) {
    return success({
      data: emptyCdfData,
      revision: scope.revision,
      canEdit: false,
    });
  }

  const result = await loadCdfData(db, email);
  const { canEdit, teacherId, revision, unchanged } = snapshot(result.context);
  if (unchanged) return new Response(null, { status: 204, headers });
  const data = canEdit
    ? result.data
    : teacherId
      ? filterCdfForTeacher(result.data, teacherId)
      : emptyCdfData;
  return success({ data, revision, canEdit });
}

function fields(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {};
}

export async function handleCdf(
  request: Request,
  db: D1Database,
  email: string
): Promise<Response> {
  const actor = normalizeEmail(email);
  try {
    if (request.method === "GET") {
      const params = new URL(request.url).searchParams;
      if (params.get("operation") === "assignments")
        return success(await listAssignments(db, actor));
      return await read(db, actor, params);
    }

    if (
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    ) {
      return failure(415, "請求格式錯誤。");
    }
    const input = fields(await request.json().catch(() => null));
    if (input.operation === "recordStudentAttendance") {
      const { revision, date, studentId } = input;
      const marks = parseAttendance(input.marks);
      if (
        !(
          (typeof revision === "number" && Number.isSafeInteger(revision)) ||
          (typeof revision === "string" && revision)
        ) ||
        typeof date !== "string" ||
        typeof studentId !== "string" ||
        !studentId ||
        marks === null
      ) {
        return failure(400, "請檢查點名資料。");
      }
      const nextRevision = await recordStudentAttendance(
        db,
        actor,
        revision,
        date,
        studentId,
        marks
      );
      return success({ ok: true, revision: nextRevision });
    }

    if (input?.operation === "recordAttendance") {
      const { revision, date, lessonId } = input;
      const attendance = parseAttendance(input.attendance);
      if (
        typeof revision !== "string" ||
        !revision ||
        typeof date !== "string" ||
        typeof lessonId !== "string" ||
        attendance === null
      ) {
        return failure(400, "請檢查點名資料。");
      }
      await recordAttendance(db, actor, revision, date, lessonId, attendance);
      return success({ ok: true });
    }

    const { revision } = input;
    if (typeof revision !== "number" || !Number.isSafeInteger(revision)) {
      return failure(400, "課務資料格式錯誤。");
    }
    if (input.operation === "updateAccountAccess") {
      const { kind, teacherId } = fields(input.access);
      let access: AccountAccess;
      if (kind === "unlinked" || kind === "editor") access = { kind };
      else if (
        kind === "teacher" &&
        typeof teacherId === "string" &&
        teacherId
      ) {
        access = { kind, teacherId };
      } else {
        return failure(400, "CDF 帳戶權限資料格式錯誤。");
      }
      if (typeof input.userId !== "string" || !input.userId) {
        return failure(400, "CDF 帳戶權限資料格式錯誤。");
      }
      return success(
        await updateAccountAccess(db, actor, revision, input.userId, access)
      );
    }

    if (!fields(input.change).kind) return failure(400, "課務資料格式錯誤。");
    const change = changeSchema.safeParse(input.change);
    if (!change.success) return failure(502, "暫時未能處理課務紀錄。");
    await saveChange(db, actor, revision, change.data);
    return success({ ok: true });
  } catch (error) {
    if (error instanceof CdfError) return failure(error.status, error.message);
    return failure(502, "暫時未能處理課務紀錄。");
  }
}

export async function countIncomplete(
  db: D1Database,
  date: string
): Promise<number> {
  const { data } = await loadCdfForLessonDate(db, date);
  return lessons(data, date, date).filter((lesson) => {
    if (lesson.cancelled || closureStatus(lesson)) return false;
    const marks = Object.values(lesson.attendance);
    return marks.includes(null) && !marks.includes("老師請假");
  }).length;
}
