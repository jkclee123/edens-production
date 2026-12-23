import { ConvexError, v } from "convex/values";
import { applyChange } from "../lib/cdf/changes";
import { today } from "../lib/cdf/engine.js";
import type { Change, Data } from "../lib/cdf/types";
import { internalMutation, internalQuery } from "./_generated/server";
import { requireCdfAccess } from "./cdfAuth";
import { loadCdf, writeCdf } from "./cdfStore";
import { change } from "./cdfValidators";

const access = { email: v.string() };

export const read = internalQuery({
  args: {
    ...access,
    revision: v.optional(v.number()),
    previouslyEditable: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const canEdit = await requireCdfAccess(ctx, args);
    if (args.revision !== undefined && args.previouslyEditable === canEdit) {
      const current = await ctx.db.query("cdfState").unique();
      if (current?.revision === args.revision) return null;
    }
    const { data, state } = await loadCdf(ctx.db);
    return { data, revision: state?.revision ?? 0, canEdit };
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
  if (message.includes("teacher absence"))
    return "老師請假時不能同時記錄出席或缺席。";
  if (message.includes("date")) return "請檢查日期及課堂的生效期間。";
  return "未能儲存，請檢查姓名、課堂時間、教師及學生名單。";
}

export const save = internalMutation({
  args: { ...access, revision: v.number(), change },
  handler: async (ctx, args) => {
    await requireCdfAccess(ctx, { email: args.email }, true);
    const current = await loadCdf(ctx.db);
    if (!current.state) {
      throw new ConvexError({
        code: "CDF_NOT_INITIALIZED",
        message: "尚未匯入課務資料。",
      });
    }
    if (args.revision !== current.state.revision) {
      throw new ConvexError({
        code: "CDF_STALE_REVISION",
        message: "紀錄已更新，請重新載入後再修改。",
      });
    }

    let data: Data;
    try {
      data = applyChange(current.data, args.change);
    } catch (error) {
      throw new ConvexError({
        code: "CDF_INVALID_CHANGE",
        message: changeMessage(error),
      });
    }

    const revision = current.state.revision + 1;
    const at = Date.now();
    await writeCdf(ctx.db, current.rows, data);
    await ctx.db.patch("cdfState", current.state._id, { revision });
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
