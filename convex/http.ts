import { httpRouter } from "convex/server";
import { ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { parseAttendance } from "./cdfValidators";

const http = httpRouter();

function invalidPushRequest() {
  return Response.json({ error: "推播訂閱資料無效。" }, { status: 400 });
}

// Credentials stay in the server-to-server header, never in query arguments.
http.route({
  path: "/cdf",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const key = process.env.CDF_SERVER_KEY;
    if (!key || request.headers.get("Authorization") !== `Bearer ${key}`) {
      return new Response(null, { status: 403 });
    }
    try {
      const {
        email,
        operation,
        revision,
        previouslyEditable,
        acceptDelta,
        change,
        userId,
        access,
        date,
        lessonId,
        attendance,
        endpoint,
        subscription,
      } = await request.json();
      if (operation === "read") {
        const result = await ctx.runQuery(internal.cdf.read, {
          email,
          revision,
          previouslyEditable,
          acceptDelta,
        });
        if (result === null) return new Response(null, { status: 204 });
        return Response.json(result, {
          headers: { "Cache-Control": "no-store" },
        });
      }
      if (operation === "save") {
        await ctx.runMutation(internal.cdf.save, { email, revision, change });
        return Response.json({ ok: true });
      }
      if (operation === "recordAttendance") {
        const entries = parseAttendance(attendance);
        if (
          typeof email !== "string" ||
          typeof revision !== "string" ||
          !revision ||
          typeof date !== "string" ||
          typeof lessonId !== "string" ||
          entries === null
        ) {
          return Response.json({ error: "請檢查點名資料。" }, { status: 400 });
        }
        await ctx.runMutation(internal.cdf.recordAttendance, {
          email,
          revision,
          date,
          lessonId,
          attendance: entries,
        });
        return Response.json({ ok: true });
      }
      if (operation === "assignments") {
        const result = await ctx.runQuery(internal.cdfAssignments.list, {
          email,
        });
        return Response.json(result, {
          headers: { "Cache-Control": "no-store" },
        });
      }
      if (operation === "updateAccountAccess") {
        const result = await ctx.runMutation(
          internal.cdfAssignments.updateAccountAccess,
          {
            email,
            revision,
            userId,
            access,
          }
        );
        return Response.json(result);
      }
      if (operation === "pushSettings") {
        if (
          typeof email !== "string" ||
          (endpoint !== undefined && typeof endpoint !== "string")
        ) {
          return invalidPushRequest();
        }
        const result = await ctx.runQuery(internal.cdfPush.settings, {
          email,
          endpoint,
        });
        return Response.json(result, {
          headers: { "Cache-Control": "no-store" },
        });
      }
      if (operation === "pushSubscribe") {
        if (
          typeof email !== "string" ||
          typeof subscription?.endpoint !== "string" ||
          typeof subscription.keys?.auth !== "string" ||
          typeof subscription.keys?.p256dh !== "string"
        ) {
          return invalidPushRequest();
        }
        const { auth, p256dh } = subscription.keys;
        await ctx.runMutation(internal.cdfPush.subscribe, {
          email,
          subscription: {
            endpoint: subscription.endpoint,
            keys: { auth, p256dh },
          },
        });
        return Response.json({ ok: true });
      }
      if (operation === "pushUnsubscribe" || operation === "pushTest") {
        if (typeof email !== "string" || typeof endpoint !== "string") {
          return invalidPushRequest();
        }
        if (operation === "pushUnsubscribe") {
          await ctx.runMutation(internal.cdfPush.unsubscribe, {
            email,
            endpoint,
          });
        } else if (
          !(await ctx.runAction(internal.cdfPushDelivery.sendTest, {
            email,
            endpoint,
          }))
        ) {
          return Response.json(
            { error: "未能發送測試通知。" },
            { status: 502 }
          );
        }
        return Response.json({ ok: true });
      }
      return new Response(null, { status: 400 });
    } catch (err) {
      if (err instanceof ConvexError && err.data?.code) {
        const status =
          err.data.code === "CDF_FORBIDDEN"
            ? 403
            : err.data.code === "CDF_STALE_REVISION"
              ? 409
              : 400;
        return Response.json({ error: err.data.message }, { status });
      }
      // Never return raw validation failures containing private data.
      return Response.json(
        { error: "無法處理課務紀錄，請檢查資料後再試。" },
        { status: 500 }
      );
    }
  }),
});

export default http;
