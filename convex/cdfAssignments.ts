import { ConvexError, v } from "convex/values";
import { CDF_OWNER_EMAIL } from "../lib/cdf/editor";
import { today } from "../lib/cdf/engine.js";
import { internalMutation, internalQuery } from "./_generated/server";
import { getCdfCrew, requireCdfOwner } from "./cdfAuth";

export const list = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    await requireCdfOwner(ctx, email);
    const [state, crew, users, teachers, assignments] = await Promise.all([
      ctx.db.query("cdfState").unique(),
      ctx.db.query("crewEmails").collect(),
      ctx.db.query("users").collect(),
      ctx.db.query("cdfTeachers").withIndex("by_position").collect(),
      ctx.db.query("cdfTeacherAssignments").collect(),
    ]);
    const crewByEmail = new Map(
      crew.map((member) => [member.normalizedEmail, member])
    );
    const teacherByEmail = new Map(
      assignments.map(({ teacherId, normalizedEmail }) => [
        normalizedEmail,
        teacherId,
      ])
    );

    return {
      revision: state?.revision ?? 0,
      users: users.flatMap(({ _id, name, email, normalizedEmail }) => {
        const member = crewByEmail.get(normalizedEmail);
        if (!member) return [];
        const isOwner = normalizedEmail === CDF_OWNER_EMAIL;
        return [
          {
            id: _id,
            name,
            email,
            isOwner,
            canEdit: isOwner || member.cdfEditor === true,
            teacherId: isOwner
              ? null
              : (teacherByEmail.get(normalizedEmail) ?? null),
          },
        ];
      }),
      teachers: teachers.map(({ value: { id, name, active } }) => ({
        id,
        name,
        active,
      })),
    };
  },
});

function invalidAssignment(message: string) {
  return new ConvexError({ code: "CDF_INVALID_ASSIGNMENT", message });
}

export const updateAccountAccess = internalMutation({
  args: {
    email: v.string(),
    revision: v.number(),
    userId: v.string(),
    access: v.union(
      v.object({ kind: v.literal("unlinked") }),
      v.object({ kind: v.literal("teacher"), teacherId: v.string() }),
      v.object({ kind: v.literal("editor") })
    ),
  },
  handler: async (ctx, { email, revision, userId, access }) => {
    const actor = await requireCdfOwner(ctx, email);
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

    const id = ctx.db.normalizeId("users", userId);
    const user = id && (await ctx.db.get("users", id));
    if (!user) throw invalidAssignment("找不到所選的 Eden 帳戶。");

    const { normalizedEmail } = user;
    if (normalizedEmail === CDF_OWNER_EMAIL) {
      throw invalidAssignment("無法變更 CDF 管理者的權限。");
    }
    const [member, current] = await Promise.all([
      getCdfCrew(ctx, normalizedEmail),
      ctx.db
        .query("cdfTeacherAssignments")
        .withIndex("by_normalizedEmail", (q) =>
          q.eq("normalizedEmail", normalizedEmail)
        )
        .unique(),
    ]);
    if (!member) throw invalidAssignment("所選的 Eden 帳戶已不在成員名單內。");

    const teacherId = access.kind === "teacher" ? access.teacherId : null;
    const canEdit = access.kind === "editor";
    const previousTeacherId = current?.teacherId ?? null;
    const teacherChanged = previousTeacherId !== teacherId;
    const editorChanged = (member.cdfEditor === true) !== canEdit;
    if (teacherId !== null) {
      const [teacher, assigned] = await Promise.all([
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
      if (assigned && assigned.normalizedEmail !== normalizedEmail) {
        const otherEmail = assigned.normalizedEmail;
        if (otherEmail !== CDF_OWNER_EMAIL) {
          const [otherMember, otherUser] = await Promise.all([
            getCdfCrew(ctx, otherEmail),
            ctx.db
              .query("users")
              .withIndex("by_normalizedEmail", (q) =>
                q.eq("normalizedEmail", otherEmail)
              )
              .first(),
          ]);
          if (otherMember && otherUser) {
            throw invalidAssignment("此教師已連結至另一個 Eden 帳戶。");
          }
        }
        await ctx.db.delete("cdfTeacherAssignments", assigned._id);
      }
    }
    if (!teacherChanged && !editorChanged) return { revision };

    if (teacherChanged) {
      if (current && teacherId === null) {
        await ctx.db.delete("cdfTeacherAssignments", current._id);
      } else if (current && teacherId !== null) {
        await ctx.db.patch("cdfTeacherAssignments", current._id, { teacherId });
      } else if (teacherId !== null) {
        await ctx.db.insert("cdfTeacherAssignments", {
          teacherId,
          normalizedEmail,
        });
      }
    }
    if (editorChanged) {
      await ctx.db.patch("crewEmails", member._id, {
        cdfEditor: canEdit ? true : undefined,
      });
    }

    const nextRevision = revision + 1;
    await ctx.db.patch("cdfState", state._id, { revision: nextRevision });
    const targets: string[] = [];
    if (teacherChanged && previousTeacherId !== null)
      targets.push(previousTeacherId);
    if (teacherChanged && teacherId !== null) targets.push(teacherId);
    if (editorChanged) targets.push(normalizedEmail);
    const at = Date.now();
    await ctx.db.insert("cdfAudit", {
      revision: nextRevision,
      actor,
      kind: editorChanged ? "accountAccess" : "teacherAssignment",
      targets,
      at,
      date: today(new Date(at)),
    });
    return { revision: nextRevision };
  },
});
