import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { normalizeEmail } from "./_auth";

// The email comes exclusively from the authenticated Next.js server.
export async function requireCdfAccess(
  ctx: QueryCtx | MutationCtx,
  args: { email: string },
  write = false
): Promise<boolean> {
  const email = normalizeEmail(args.email);
  const member = await ctx.db
    .query("crewEmails")
    .withIndex("by_normalizedEmail", (q) => q.eq("normalizedEmail", email))
    .first();
  const canEdit = email === "jkclee123@gmail.com";
  if (!member || (write && !canEdit)) {
    throw new ConvexError({
      code: "CDF_FORBIDDEN",
      message: "沒有權限執行此操作。",
    });
  }
  return canEdit;
}
