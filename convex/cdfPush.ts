import { ConvexError, v } from "convex/values";
import { CDF_OWNER_EMAIL } from "../lib/cdf/editor";
import { closureStatus, lessons, today } from "../lib/cdf/engine.js";
import {
  internalMutation,
  internalQuery,
  type DatabaseReader,
} from "./_generated/server";
import { getCdfCrew, requireCdfOwner } from "./cdfAuth";
import { getPushConfig, normalizePushEndpoint } from "./cdfPushConfig";
import { loadCdfForLessonDate } from "./cdfStore";

const keys = v.object({ auth: v.string(), p256dh: v.string() });
const subscription = v.object({ endpoint: v.string(), keys });
const device = { email: v.string(), endpoint: v.string() };

function invalidSubscription() {
  return new ConvexError({
    code: "CDF_INVALID_PUSH_SUBSCRIPTION",
    message: "推播訂閱資料無效。",
  });
}

function lookup(db: DatabaseReader, email: string, endpoint: string) {
  const normalized = normalizePushEndpoint(endpoint);
  if (!normalized) throw invalidSubscription();
  return db
    .query("cdfPushSubscriptions")
    .withIndex("by_email_endpoint", (q) =>
      q.eq("email", email).eq("endpoint", normalized)
    )
    .unique();
}

export const settings = internalQuery({
  args: { email: v.string(), endpoint: v.optional(v.string()) },
  handler: async (ctx, { email, endpoint }) => {
    const owner = await requireCdfOwner(ctx, email);
    return {
      publicKey: getPushConfig()?.vapidDetails.publicKey ?? null,
      enabled:
        endpoint !== undefined &&
        Boolean(await lookup(ctx.db, owner, endpoint)),
    };
  },
});

export const subscribe = internalMutation({
  args: { email: v.string(), subscription },
  handler: async (ctx, { email, subscription }) => {
    const owner = await requireCdfOwner(ctx, email);
    const { keys } = subscription;
    const endpoint = normalizePushEndpoint(subscription.endpoint);
    if (
      !endpoint ||
      !/^[A-Za-z0-9_-]{22}(?:==)?$/.test(keys.auth) ||
      !/^B[A-Za-z0-9_-]{86}=?$/.test(keys.p256dh)
    ) {
      throw invalidSubscription();
    }
    if (!getPushConfig()) {
      throw new ConvexError({
        code: "CDF_PUSH_UNAVAILABLE",
        message: "暫時未能開啟推播提醒。",
      });
    }

    const current = await lookup(ctx.db, owner, endpoint);
    if (current) {
      await ctx.db.patch("cdfPushSubscriptions", current._id, { keys });
    } else {
      await ctx.db.insert("cdfPushSubscriptions", {
        email: owner,
        endpoint,
        keys,
      });
    }
  },
});

export const unsubscribe = internalMutation({
  args: device,
  handler: async (ctx, { email, endpoint }) => {
    const owner = await requireCdfOwner(ctx, email);
    const current = await lookup(ctx.db, owner, endpoint);
    if (current) await ctx.db.delete("cdfPushSubscriptions", current._id);
  },
});

export const testSubscription = internalQuery({
  args: device,
  handler: async (ctx, { email, endpoint }) => {
    const owner = await requireCdfOwner(ctx, email);
    return lookup(ctx.db, owner, endpoint);
  },
});

export const claimReminders = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (!(await getCdfCrew(ctx, CDF_OWNER_EMAIL))) return null;

    const date = today();
    const subscriptions = await ctx.db
      .query("cdfPushSubscriptions")
      .withIndex("by_email_endpoint", (q) => q.eq("email", CDF_OWNER_EMAIL))
      .collect();
    const devices = subscriptions.filter(
      ({ lastReminderDate }) => lastReminderDate !== date
    );
    if (!devices.length) return null;

    const { data } = await loadCdfForLessonDate(ctx.db, date);
    const count = lessons(data, date, date).filter((lesson) => {
      if (lesson.cancelled || closureStatus(lesson)) return false;
      const marks = Object.values(lesson.attendance);
      return marks.includes(null) && !marks.includes("老師請假");
    }).length;
    if (!count) return null;

    // Claim before delivery because a timed-out request may already have been accepted.
    await Promise.all(
      devices.map(({ _id }) =>
        ctx.db.patch("cdfPushSubscriptions", _id, { lastReminderDate: date })
      )
    );
    return { date, count, devices };
  },
});

export const removeExpired = internalMutation({
  args: { id: v.id("cdfPushSubscriptions"), keys },
  handler: async (ctx, { id, keys }) => {
    const current = await ctx.db.get("cdfPushSubscriptions", id);
    if (
      current?.keys.auth === keys.auth &&
      current.keys.p256dh === keys.p256dh
    ) {
      await ctx.db.delete("cdfPushSubscriptions", id);
    }
  },
});
