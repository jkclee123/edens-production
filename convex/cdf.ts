import { ConvexError, v } from "convex/values";
import { applyChange } from "../lib/cdf/changes";
import { today } from "../lib/cdf/engine.js";
import type { Change, Data } from "../lib/cdf/types";
import { internalMutation, internalQuery } from "./_generated/server";
import { requireCdfAccess } from "./cdfAuth";
import { emptyCdfData, filterCdfForTeacher } from "./cdfPrivacy";
import {
  loadCdfData,
  loadCdfDelta,
  loadCdfForChange,
  writeCdf,
} from "./cdfStore";
import { change } from "./cdfValidators";

const access = { email: v.string() };

export const read = internalQuery({
  args: {
    ...access,
    revision: v.optional(v.union(v.number(), v.string())),
    previouslyEditable: v.optional(v.boolean()),
    acceptDelta: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const access = await requireCdfAccess(ctx, args);
    const state = await ctx.db.query("cdfState").unique();
    const knownRevision = args.revision;
    if (!access.canEdit) {
      const { teacherId } = access;
      // Numeric viewer revisions came from unscoped snapshots. A revision
      // also identifies the viewer's scope when an account changes.
      const revision = `viewer:${teacherId ?? ""}:${state?.revision ?? 0}`;
      if (args.previouslyEditable === false && knownRevision === revision)
        return null;

      const data = teacherId
        ? filterCdfForTeacher((await loadCdfData(ctx.db)).data, teacherId)
        : emptyCdfData;
      return { data, revision, canEdit: false };
    }

    if (
      state &&
      typeof knownRevision === "number" &&
      args.previouslyEditable === true
    ) {
      if (state.revision === knownRevision) return null;
      if (
        args.acceptDelta &&
        Number.isSafeInteger(knownRevision) &&
        knownRevision > 0 &&
        state.deltaBaseRevision !== undefined &&
        knownRevision >= state.deltaBaseRevision &&
        knownRevision < state.revision
      ) {
        return {
          revision: state.revision,
          canEdit: true,
          delta: await loadCdfDelta(ctx.db, knownRevision),
        };
      }
    }
    const { data } = await loadCdfData(ctx.db);
    return { data, revision: state?.revision ?? 0, canEdit: true };
  },
});

function changedRecords(change: Change): string[] {
  switch (change.kind) {
    case "student":
    case "teacher":
    case "lesson":
      return [change.value.id];
    case "transfer":
      return [change.value.id, change.destination.id];
    case "slot":
      return [`${change.value.class_id}:${change.value.from}`];
    case "slots":
      return change.values.map(
        ({ value }) => `${value.class_id}:${value.from}`
      );
  }
}

// Validation diagnostics also power the local import tool. Give editors an
// actionable message without exposing raw database or import errors.
function changeMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const conflict =
    /^Time clash(?: on (\d{4}-\d{2}-\d{2}))? between classes (\S+) and (\S+) for (.+)\.$/.exec(
      message
    );
  if (conflict) {
    const [, date, first, second, people] = conflict;
    const who = people
      .replaceAll("teacher ", "教師 ")
      .replaceAll("student ", "學生 ");
    return `${date ?? ""} 課堂 ${first} 和 ${second} 時間重疊，請檢查${who} 的安排。`.trim();
  }
  if (message.includes("overlapping timetable versions"))
    return "同一課堂的生效日期不能重疊。";
  if (message.includes("transfer"))
    return "請選擇同日兩堂未取消的課堂，調班後的點名必須留空。";
  if (message.includes("teacher absence with a substitute")) {
    return "課堂已有代課老師，請移除點名中的老師請假。";
  }
  if (message.includes("teacher absence"))
    return "老師請假時不能同時記錄出席或缺席。";
  if (message.includes("Conflicting teacher hours")) {
    return "課堂與歷史工時紀錄有衝突，請檢查當天的點名及教師資料。";
  }
  if (message.includes("date")) return "請檢查日期及課堂的生效期間。";
  return "未能儲存，請檢查姓名、課堂時間、教師及學生名單。";
}

export const save = internalMutation({
  args: { ...access, revision: v.number(), change },
  handler: async (ctx, args) => {
    await requireCdfAccess(ctx, { email: args.email }, true);
    const state = await ctx.db.query("cdfState").unique();
    if (!state) {
      throw new ConvexError({
        code: "CDF_NOT_INITIALIZED",
        message: "尚未匯入課務資料。",
      });
    }
    if (args.revision !== state.revision) {
      throw new ConvexError({
        code: "CDF_STALE_REVISION",
        message: "紀錄已更新，請重新載入後再修改。",
      });
    }

    const current = await loadCdfForChange(ctx.db, args.change);
    let data: Data;
    try {
      data = applyChange(current.data, args.change);
    } catch (error) {
      throw new ConvexError({
        code: "CDF_INVALID_CHANGE",
        message: changeMessage(error),
      });
    }

    const revision = state.revision + 1;
    const at = Date.now();
    await writeCdf(ctx.db, current.rows, data, revision);
    // Earlier revisions may include changes that predate row-level revision tracking.
    await ctx.db.patch("cdfState", state._id, {
      revision,
      deltaBaseRevision: state.deltaBaseRevision ?? state.revision,
    });
    await ctx.db.insert("cdfAudit", {
      revision,
      actor: args.email.trim().toLowerCase(),
      kind: args.change.kind,
      targets: changedRecords(args.change),
      at,
      date: today(new Date(at)),
    });
    return { revision };
  },
});
