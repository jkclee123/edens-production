import { query, internalQuery, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { normalizeEmail } from "./_auth";

/**
 * Check if an email is in the allowlist
 * Used during sign-in to gate access
 *
 * NOTE: This is intentionally public (no auth check) because it's called
 * during the sign-in flow before the user is authenticated.
 */
export const isAllowed = query({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const normalized = normalizeEmail(args.email);
    const crewEmail = await ctx.db
      .query("crewEmails")
      .withIndex("by_normalizedEmail", (q) =>
        q.eq("normalizedEmail", normalized)
      )
      .first();

    return crewEmail !== null;
  },
});

// Crew membership grants access to private records. Only deployment
// administrators can enumerate or change it via internal functions.
export const list = internalQuery({
  args: {},
  handler: async (ctx) => ctx.db.query("crewEmails").collect(),
});

export const add = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const normalized = normalizeEmail(args.email);

    // Check if already exists
    const existing = await ctx.db
      .query("crewEmails")
      .withIndex("by_normalizedEmail", (q) =>
        q.eq("normalizedEmail", normalized)
      )
      .first();

    if (existing) {
      return existing._id;
    }

    return await ctx.db.insert("crewEmails", {
      email: args.email.trim(),
      normalizedEmail: normalized,
      createdAt: Date.now(),
    });
  },
});

export const remove = internalMutation({
  args: { id: v.id("crewEmails") },
  handler: async (ctx, args) => {
    await ctx.db.delete(args.id);
  },
});
