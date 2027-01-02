import start from "@tanstack/react-start/server-entry";
import { createAuth, readSession } from "@/server/auth";
import type { Env } from "@/server/env";
import { cleanExpiredUploads } from "@/server/crew/photos";
import { handleCrew } from "@/server/crew";
import { handleCdf } from "@/server/cdf";
import { handlePush, scheduledPush } from "@/server/push";
export { CrewEvents } from "./events";

function failure(status: number, error: string) {
  return Response.json(
    { error },
    { status, headers: { "Cache-Control": "private, no-store" } }
  );
}

async function api(
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  url: URL
) {
  const path = url.pathname;
  if (path.startsWith("/api/auth/")) return createAuth(env).handler(request);
  const write = request.method !== "GET";
  if (
    (write || path === "/api/events") &&
    request.headers.get("Origin") !== url.origin
  )
    return failure(403, "請在本網站內操作。");
  if (write && request.method !== "POST") return failure(405, "不支援此操作。");
  if (
    write &&
    !path.startsWith("/api/photos") &&
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return failure(415, "請求格式錯誤。");
  const session = await readSession(request, env);
  const email = session?.user.email;
  const guest = [
    "/api/data/inventory.list",
    "/api/data/locations.list",
    "/api/data/dailyVerse.get",
  ].includes(path);
  if (!session && !guest) return failure(401, "請重新登入。");
  const channel = () => env.EVENTS.get(env.EVENTS.idFromName("crew"));
  if (path === "/api/events" && session) {
    if (request.headers.get("Upgrade") !== "websocket")
      return failure(426, "WebSocket required");
    return channel().fetch("https://events/connect", {
      headers: { Upgrade: "websocket", "X-Expires": String(session.expiresAt) },
    });
  }
  let result: Response;
  if (path === "/api/cdf" && email)
    result = await handleCdf(request, env.DB, email);
  else if (path === "/api/push" && email && write)
    result = await handlePush(request, env, email);
  else if (
    (path.startsWith("/api/data/") && write) ||
    path === "/api/photos" ||
    path.startsWith("/api/photos/")
  )
    result = await handleCrew(request, env, email ?? null);
  else return failure(404, "找不到此操作。");
  if (
    result.ok &&
    write &&
    (path === "/api/cdf" ||
      (path.startsWith("/api/data/") &&
        !/\.(list|listWithOrders|getCurrent|get|generateUploadUrl)$/.test(
          path
        )))
  ) {
    ctx.waitUntil(
      channel()
        .fetch("https://events/notify", { method: "POST" })
        .catch(() => console.warn("Live refresh unavailable"))
    );
  }
  const response = new Response(result.body, result);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      if (
        url.origin === "https://edens-production.jkclee123.workers.dev" &&
        env.BETTER_AUTH_URL === "https://production.edens-core.com" &&
        (request.method === "GET" || request.method === "HEAD")
      ) {
        url.host = "production.edens-core.com";
        return new Response(null, {
          status: 302,
          headers: { Location: url.href, "Cache-Control": "no-store" },
        });
      }
      const result = await start.fetch(request);
      if (url.pathname === "/offline") return result;
      const response = new Response(result.body, result);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
    try {
      return await api(request, env, ctx, url);
    } catch (error) {
      console.error(
        "API failure",
        error instanceof Error ? error.name : "unknown"
      );
      return failure(500, "暫時未能處理，請稍後再試。");
    }
  },
  scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (event.cron === "0 23 * * *") {
      ctx.waitUntil(cleanExpiredUploads(env, event.scheduledTime));
      // Keep a week of deduplication history for late and repeated cron events.
      const cutoff = Math.floor(event.scheduledTime / 60_000) - 7 * 24 * 60;
      ctx.waitUntil(
        env.DB.prepare("DELETE FROM push_todo_claims WHERE scheduled_minute < ?")
          .bind(cutoff)
          .run()
      );
    } else {
      ctx.waitUntil(scheduledPush(event.cron, env, event.scheduledTime));
    }
  },
} satisfies ExportedHandler<Env>;
