import { auth } from "@/auth";
import { CDF_OWNER_EMAIL } from "@/lib/cdf/editor";
import { normalizeEmail } from "@/lib/normalizeEmail";

const responseHeaders = { "Cache-Control": "private, no-store" };

function failure(status: number, error: string) {
  return Response.json({ error }, { status, headers: responseHeaders });
}

async function handle(request: Request) {
  const email = (await auth())?.user?.email;
  if (!email) return failure(401, "請重新登入。");

  const key = process.env.CDF_SERVER_KEY;
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!key || !url?.endsWith(".convex.cloud")) {
    return failure(503, "課務系統暫未設定。");
  }
  const identity = { email: normalizeEmail(email) };
  let payload;
  if (request.method === "POST") {
    const origin = request.headers.get("origin");
    if (!origin || new URL(request.url).origin !== origin) {
      return failure(403, "請在本網站內儲存紀錄。");
    }
    if (
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    ) {
      return failure(415, "請求格式錯誤。");
    }
    const input = await request.json().catch(() => null);
    if (
      input?.operation === "pushSettings" ||
      input?.operation === "pushSubscribe" ||
      input?.operation === "pushUnsubscribe" ||
      input?.operation === "pushTest"
    ) {
      if (identity.email !== CDF_OWNER_EMAIL)
        return failure(403, "沒有權限設定點名提醒。");
      const { operation, endpoint, subscription } = input;
      payload =
        operation === "pushSubscribe"
          ? { ...identity, operation, subscription }
          : { ...identity, operation, endpoint };
    } else if (input?.operation === "recordAttendance") {
      payload = {
        ...identity,
        operation: "recordAttendance",
        revision: input.revision,
        date: input.date,
        lessonId: input.lessonId,
        attendance: input.attendance,
      };
    } else if (!Number.isSafeInteger(input?.revision)) {
      return failure(400, "課務資料格式錯誤。");
    } else if (input.operation === "updateAccountAccess") {
      const { kind, teacherId } = input.access ?? {};
      if (
        typeof input.userId !== "string" ||
        !input.userId ||
        (kind !== "unlinked" &&
          kind !== "editor" &&
          (kind !== "teacher" || typeof teacherId !== "string" || !teacherId))
      ) {
        return failure(400, "CDF 帳戶權限資料格式錯誤。");
      }
      payload = {
        ...identity,
        operation: "updateAccountAccess",
        revision: input.revision,
        userId: input.userId,
        access: kind === "teacher" ? { kind, teacherId } : { kind },
      };
    } else {
      if (!input?.change?.kind) return failure(400, "課務資料格式錯誤。");
      payload = {
        ...identity,
        operation: "save",
        revision: input.revision,
        change: input.change,
      };
    }
  } else {
    const params = new URL(request.url).searchParams;
    if (params.get("operation") === "assignments") {
      payload = { ...identity, operation: "assignments" };
    } else {
      const token = params.get("revision");
      const lastRole = params.get("canEdit");
      const editorRevision = Number(token);
      const revision =
        lastRole === "true" &&
        Number.isSafeInteger(editorRevision) &&
        editorRevision > 0
          ? editorRevision
          : lastRole === "false" &&
              token &&
              !Number.isSafeInteger(editorRevision)
            ? token
            : undefined;
      payload = {
        ...identity,
        operation: "read",
        ...(revision !== undefined && {
          revision,
          previouslyEditable: lastRole === "true",
          ...(params.get("delta") === "1" && { acceptDelta: true }),
        }),
      };
    }
  }

  try {
    const upstream = await fetch(url.replace(/\.cloud$/, ".site/cdf"), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      redirect: "error",
    });
    if (upstream.status === 204)
      return new Response(null, { status: 204, headers: responseHeaders });
    if (upstream.status === 403)
      return failure(403, "沒有權限存取此課務紀錄。");
    if (upstream.status === 409)
      return failure(409, "紀錄已更新，請重新載入後再修改。");
    if (upstream.status === 400) {
      const body = await upstream.json();
      return failure(400, body.error || "請檢查課務資料。");
    }
    if (!upstream.ok) return failure(502, "暫時未能處理課務紀錄。");
    const body = await upstream.json();
    if (
      payload.operation === "read" &&
      body?.canEdit === false &&
      typeof body.revision !== "string"
    ) {
      return failure(503, "課務系統暫時無法提供教師紀錄。");
    }
    return Response.json(body, { headers: responseHeaders });
  } catch {
    return failure(502, "無法連接課務系統，請稍後再試。");
  }
}

export { handle as GET, handle as POST };
