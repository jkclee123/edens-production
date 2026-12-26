import { z } from "zod";
import {
  byId,
  CrewError,
  endpoint,
  id,
  noArgs,
  normalizeEmail,
  requireUser,
  type CrewContext,
} from "./shared";

const photoPath = "/api/photos";
const maxBytes = 25 * 1024 * 1024;
const imageTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/bmp",
  "image/x-icon",
  "image/heic",
  "image/heif",
  "image/tiff",
]);

export function photoUrl(photoId: string) {
  return `${photoPath}/${encodeURIComponent(photoId)}`;
}

async function readPhoto(request: Request) {
  if (Number(request.headers.get("Content-Length")) > maxBytes) {
    throw new CrewError(413, "Photo is too large");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new CrewError(400, "Photo is empty");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new CrewError(413, "Photo is too large");
    }
    chunks.push(value);
  }
  if (!size) throw new CrewError(400, "Photo is empty");
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body.buffer;
}

export async function handlePhotos(
  request: Request,
  ctx: CrewContext,
  path: string
): Promise<Response> {
  if (ctx.email === null) throw new CrewError(401, "Authentication required");

  const match = /^\/api\/photos\/([^/]+)$/.exec(path);
  if (!match) throw new CrewError(404, "Photo not found");
  let key: string;
  try {
    key = decodeURIComponent(match[1]);
  } catch {
    throw new CrewError(400, "Invalid photo ID");
  }

  if (request.method === "GET" || request.method === "HEAD") {
    const linked = await ctx.DB.prepare(
      "SELECT 1 FROM todos WHERE photoId = ? AND isActive = 1"
    )
      .bind(key)
      .first();
    if (!linked) throw new CrewError(404, "Photo not found");
    const photo =
      request.method === "HEAD"
        ? await ctx.PHOTOS.head(key)
        : await ctx.PHOTOS.get(key);
    if (!photo) throw new CrewError(404, "Photo not found");

    const type = photo.httpMetadata?.contentType
      ?.split(";")[0]
      .trim()
      .toLowerCase();
    const body =
      "body" in photo ? (photo.body as ReadableStream<Uint8Array>) : null;
    return new Response(body, {
      headers: {
        "Content-Type":
          type && imageTypes.has(type) ? type : "application/octet-stream",
        "Content-Length": String(photo.size),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  }
  if (request.method !== "POST") throw new CrewError(405, "Method not allowed");

  const email = normalizeEmail(ctx.email);
  const ticket = await ctx.DB.prepare(
    `
    SELECT 1 FROM todoPhotoUploads WHERE photoId = ? AND normalizedEmail = ? AND expiresAt > ? AND uploadStarted = 0
  `
  )
    .bind(key, email, Date.now())
    .first();
  if (!ticket) throw new CrewError(404, "Upload URL expired or already used");

  const type = request.headers
    .get("Content-Type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (!type || !imageTypes.has(type))
    throw new CrewError(415, "Unsupported photo type");
  const body = await readPhoto(request);
  const claimed = await ctx.DB.prepare(
    `
    UPDATE todoPhotoUploads SET uploadStarted = 1
    WHERE photoId = ? AND normalizedEmail = ? AND expiresAt > ? AND uploadStarted = 0
  `
  )
    .bind(key, email, Date.now())
    .run();
  if (!claimed.meta.changes)
    throw new CrewError(404, "Upload URL expired or already used");

  await ctx.PHOTOS.put(key, body, { httpMetadata: { contentType: type } });
  return Response.json({ storageId: key });
}

interface TaskPhoto {
  isActive: number;
  photoId: string | null;
}

function taskPhoto(ctx: CrewContext, id: string) {
  return ctx.DB.prepare("SELECT isActive, photoId FROM todos WHERE _id = ?")
    .bind(id)
    .first<TaskPhoto>();
}

async function deleteUnlinkedPhoto(ctx: CrewContext, photoId: string | null) {
  if (!photoId) return;
  const stillLinked = await ctx.DB.prepare(
    "SELECT 1 FROM todos WHERE photoId = ?"
  )
    .bind(photoId)
    .first();
  if (!stillLinked) await ctx.PHOTOS.delete(photoId);
}

async function clearPhoto(ctx: CrewContext, id: string, removeTask: boolean) {
  await requireUser(ctx);
  const task = await taskPhoto(ctx, id);
  if (!task) throw new CrewError(404, "Task not found");
  if (removeTask && !task.isActive) return;
  if (!removeTask && !task.photoId) return id;

  const result = await ctx.DB.prepare(
    `
    UPDATE todos SET photoId = NULL, updatedAt = ?${removeTask ? ", isActive = 0" : ""}
    WHERE _id = ? AND photoId IS ?
  `
  )
    .bind(Date.now(), id, task.photoId)
    .run();
  if (!result.meta.changes)
    throw new CrewError(409, "Task photo changed. Please try again.");

  await deleteUnlinkedPhoto(ctx, task.photoId);
  if (!removeTask) return id;
}

export const photoActions = {
  remove: endpoint(byId, (ctx, { id }) => clearPhoto(ctx, id, true)),
  removePhoto: endpoint(byId, (ctx, { id }) => clearPhoto(ctx, id, false)),
  generateUploadUrl: endpoint(noArgs, async (ctx) => {
    const user = await requireUser(ctx);
    const key = crypto.randomUUID();
    await ctx.DB.prepare(
      "INSERT INTO todoPhotoUploads (photoId, normalizedEmail, expiresAt) VALUES (?, ?, ?)"
    )
      .bind(key, user.normalizedEmail, Date.now() + 15 * 60 * 1000)
      .run();
    return photoUrl(key);
  }),
  setPhoto: endpoint(
    byId.extend({ storageId: id }),
    async (ctx, { id, storageId }) => {
      const user = await requireUser(ctx);
      const task = await taskPhoto(ctx, id);
      if (!task?.isActive) throw new CrewError(404, "Task not found");
      if (task.photoId === storageId) return id;

      const now = Date.now();
      const ticket = await ctx.DB.prepare(
        `
      SELECT 1 FROM todoPhotoUploads
      WHERE photoId = ? AND normalizedEmail = ? AND expiresAt > ? AND uploadStarted = 1
    `
      )
        .bind(storageId, user.normalizedEmail, now)
        .first();
      if (!ticket || !(await ctx.PHOTOS.head(storageId)))
        throw new CrewError(404, "Uploaded photo not found");

      // Commit the new attachment and consume its upload ticket together. The
      // previous key is safe to delete once no imported or current task uses it.
      const [updated] = await ctx.DB.batch([
        ctx.DB.prepare(
          `
        UPDATE todos SET photoId = ?, updatedAt = ?
        WHERE _id = ? AND isActive = 1 AND photoId IS ?
          AND EXISTS (SELECT 1 FROM todoPhotoUploads WHERE photoId = ? AND normalizedEmail = ? AND expiresAt > ?)
      `
        ).bind(
          storageId,
          now,
          id,
          task.photoId,
          storageId,
          user.normalizedEmail,
          now
        ),
        ctx.DB.prepare(
          `
        DELETE FROM todoPhotoUploads WHERE photoId = ? AND EXISTS (SELECT 1 FROM todos WHERE _id = ? AND photoId = ?)
      `
        ).bind(storageId, id, storageId),
      ]);
      if (!updated.meta.changes)
        throw new CrewError(409, "Task photo changed. Please try again.");
      await deleteUnlinkedPhoto(ctx, task.photoId);
      return id;
    }
  ),
};

// A browser may leave after uploading, before setPhoto links the object to a task.
export async function cleanExpiredUploads(
  env: Pick<CrewContext, "DB" | "PHOTOS">,
  now: number
) {
  const { results } = await env.DB.prepare(
    `
    SELECT photoId FROM todoPhotoUploads u WHERE expiresAt <= ?
    AND NOT EXISTS (SELECT 1 FROM todos WHERE photoId=u.photoId)
    ORDER BY expiresAt LIMIT 100
  `
  )
    .bind(now - 3600000)
    .all<{ photoId: string }>();
  if (!results.length) return;
  const keys = results.map((row) => row.photoId);
  await env.PHOTOS.delete(keys);
  await env.DB.prepare(
    "DELETE FROM todoPhotoUploads WHERE photoId IN (SELECT value FROM json_each(?))"
  )
    .bind(JSON.stringify(keys))
    .run();
}
