import { ConvexError } from "convex/values";
import { CDF_OWNER_EMAIL } from "../lib/cdf/editor";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { normalizeEmail } from "./_auth";

export function getCdfCrew(
  ctx: QueryCtx | MutationCtx,
  normalizedEmail: string
) {
  return ctx.db
    .query("crewEmails")
    .withIndex("by_normalizedEmail", (q) =>
      q.eq("normalizedEmail", normalizedEmail)
    )
    .first();
}

function forbidden() {
  return new ConvexError({
    code: "CDF_FORBIDDEN",
    message: "沒有權限執行此操作。",
  });
}

export async function requireCdfOwner(
  ctx: QueryCtx | MutationCtx,
  email: string
) {
  const normalizedEmail = normalizeEmail(email);
  if (
    normalizedEmail !== CDF_OWNER_EMAIL ||
    !(await getCdfCrew(ctx, normalizedEmail))
  ) {
    throw forbidden();
  }
  return normalizedEmail;
}

// The email comes exclusively from the authenticated Next.js server.
export async function requireCdfAccess(
  ctx: QueryCtx | MutationCtx,
  args: { email: string },
  write = false
) {
  const email = normalizeEmail(args.email);
  const member = await getCdfCrew(ctx, email);
  const canEdit = email === CDF_OWNER_EMAIL || member?.cdfEditor === true;
  if (!member || (write && !canEdit)) throw forbidden();
  if (canEdit) return { canEdit: true as const };
  const assignment = await ctx.db
    .query("cdfTeacherAssignments")
    .withIndex("by_normalizedEmail", (q) => q.eq("normalizedEmail", email))
    .unique();
  return { canEdit: false as const, teacherId: assignment?.teacherId };
}
