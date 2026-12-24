"use node";

import { v } from "convex/values";
import { generateRequestDetails } from "web-push";
import { today } from "../lib/cdf/engine.js";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { getPushConfig, normalizePushEndpoint } from "./cdfPushConfig";

type PushConfig = NonNullable<ReturnType<typeof getPushConfig>>;

function payload(origin: string, date: string, title: string, body: string) {
  const navigate = new URL("/cdf/attendance", origin);
  navigate.searchParams.set("date", date);
  return JSON.stringify({
    web_push: 8030,
    notification: { title, body, navigate: navigate.href },
  });
}

async function deliver(
  ctx: ActionCtx,
  subscription: Doc<"cdfPushSubscriptions">,
  message: string,
  ttl: number,
  { vapidDetails }: PushConfig
) {
  const endpoint = normalizePushEndpoint(subscription.endpoint);
  if (!endpoint) return false;

  try {
    const { keys } = subscription;
    const request = generateRequestDetails({ endpoint, keys }, message, {
      vapidDetails,
      TTL: ttl,
    });
    const response = await fetch(endpoint, {
      method: request.method,
      headers: request.headers,
      body: request.body ? new Uint8Array(request.body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel().catch(() => undefined);
    const expired = response.status === 404 || response.status === 410;
    if (expired) {
      await ctx.runMutation(internal.cdfPush.removeExpired, {
        id: subscription._id,
        keys,
      });
    }
    if (!response.ok && !expired) {
      console.warn("CDF push provider rejected delivery", response.status);
    }
    return response.ok;
  } catch {
    console.warn("CDF push delivery failed");
    return false;
  }
}

export const sendReminders = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const config = getPushConfig();
    if (!config) return;
    const reminder = await ctx.runMutation(internal.cdfPush.claimReminders, {});
    if (!reminder) return;

    const { date, count, devices } = reminder;
    const message = payload(
      config.origin,
      date,
      "CDF 點名提醒",
      `今日有 ${count} 堂課尚未完成點名。`
    );
    await Promise.all(
      devices.map((device) =>
        deliver(ctx, device, message, 3 * 60 * 60, config)
      )
    );
  },
});

export const sendTest = internalAction({
  args: { email: v.string(), endpoint: v.string() },
  handler: async (ctx, args): Promise<boolean> => {
    const subscription = await ctx.runQuery(
      internal.cdfPush.testSubscription,
      args
    );
    const config = getPushConfig();
    if (!subscription || !config) return false;

    return deliver(
      ctx,
      subscription,
      payload(
        config.origin,
        today(),
        "CDF 點名提醒測試",
        "已收到課務紀錄推播測試。"
      ),
      5 * 60,
      config
    );
  },
});
