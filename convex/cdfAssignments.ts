import { ConvexError, v } from "convex/values";
import { today } from "../lib/cdf/engine.js";
import { normalizeEmail } from "./_auth";
import { internalMutation, internalQuery } from "./_generated/server";
import { requireCdfAccess } from "./cdfAuth";

export const list = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    await requireCdfAccess(ctx, { email }, true);
    const [state, crew, users, teachers, assignments] = await Promise.all([
      ctx.db.query("cdfState").unique(),
      ctx.db.query("crewEmails").collect(),
      ctx.db.query("users").collect(),
      ctx.db.query("cdfTeachers").withIndex("by_position").collect(),
      ctx.db.query("cdfTeacherAssignments").collect(),
    ]);
    const crewEmails = new Set(
      crew.map(({ normalizedEmail }) => normalizedEmail)
    );
    const assignedEmails = new Map(
      assignments.map(({ teacherId, normalizedEmail }) => [
        teacherId,
        normalizedEmail,
      ])
    );

    return {
      revision: state?.revision ?? 0,
      users: users
        .filter(({ normalizedEmail }) => crewEmails.has(normalizedEmail))
        .map(({ _id, name, email, normalizedEmail }) => ({
          id: _id,
          name,
          email,
          normalizedEmail,
        })),
      teachers: teachers.map(({ value: { id, name, active } }) => ({
        id,
        name,
        active,
        assignedEmail: assignedEmails.get(id) ?? null,
      })),
    };
  },
});

function invalidAssignment(message: string) {
  return new ConvexError({ code: "CDF_INVALID_ASSIGNMENT", message });
}

export const assign = internalMutation({
  args: {
    email: v.string(),
    revision: v.number(),
    teacherId: v.string(),
    userId: v.union(v.string(), v.null()),
  },
  handler: async (ctx, { email, revision, teacherId, userId }) => {
    await requireCdfAccess(ctx, { email }, true);
    const state = await ctx.db.query("cdfState").unique();
    if (!state) {
      throw new ConvexError({
        code: "CDF_NOT_INITIALIZED",
        message: "尚未匯入課務資料。",
      });
    }
    if (state.revision !== revision) {
      throw new ConvexError({
        code: "CDF_STALE_REVISION",
        message: "紀錄已更新，請重新載入後再修改。",
      });
    }

    const [teacher, current] = await Promise.all([
      ctx.db
        .query("cdfTeachers")
        .withIndex("by_person_id", (q) => q.eq("value.id", teacherId))
        .unique(),
      ctx.db
        .query("cdfTeacherAssignments")
        .withIndex("by_teacherId", (q) => q.eq("teacherId", teacherId))
        .unique(),
    ]);
    if (!teacher) throw invalidAssignment("找不到所選的 CDF 教師。");

    if (userId === null) {
      if (!current) return { revision };
      await ctx.db.delete("cdfTeacherAssignments", current._id);
    } else {
      const id = ctx.db.normalizeId("users", userId);
      const user = id && (await ctx.db.get("users", id));
      if (!user) throw invalidAssignment("找不到所選的 Eden 帳戶。");
      const { normalizedEmail } = user;
      const [crew, assigned] = await Promise.all([
        ctx.db
          .query("crewEmails")
          .withIndex("by_normalizedEmail", (q) =>
            q.eq("normalizedEmail", normalizedEmail)
          )
          .first(),
        ctx.db
          .query("cdfTeacherAssignments")
          .withIndex("by_normalizedEmail", (q) =>
            q.eq("normalizedEmail", normalizedEmail)
          )
          .unique(),
      ]);
      if (!crew) throw invalidAssignment("所選的 Eden 帳戶已不在成員名單內。");
      if (assigned?.teacherId === teacherId) return { revision };
      if (assigned) throw invalidAssignment("此 Eden 帳戶已連結至另一位教師。");

      if (current) {
        await ctx.db.patch("cdfTeacherAssignments", current._id, {
          normalizedEmail,
        });
      } else {
        await ctx.db.insert("cdfTeacherAssignments", {
          teacherId,
          normalizedEmail,
        });
      }
    }

    const nextRevision = revision + 1;
    await ctx.db.patch("cdfState", state._id, { revision: nextRevision });
    const at = Date.now();
    await ctx.db.insert("cdfAudit", {
      revision: nextRevision,
      actor: normalizeEmail(email),
      kind: "teacherAssignment",
      targets: [teacherId],
      at,
      date: today(new Date(at)),
    });
    return { revision: nextRevision };
  },
});
