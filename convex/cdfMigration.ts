import { ConvexError, convexToJson } from "convex/values";
import { today, validate } from "../lib/cdf/engine.js";
import { internalMutation, internalQuery } from "./_generated/server";
import { loadCdf, writeCdf } from "./cdfStore";
import { data } from "./cdfValidators";

export const seed = internalMutation({
  args: { data },
  handler: async (ctx, args) => {
    if (validate(args.data).length) throw new ConvexError("CDF_SOURCE_INVALID");

    const current = await loadCdf(ctx.db);
    if (current.state) {
      if (JSON.stringify(convexToJson(current.data)) === JSON.stringify(convexToJson(args.data))) {
        return { imported: false, revision: current.state.revision };
      }
      throw new ConvexError("CDF_RECORDS_ALREADY_EXIST");
    }
    if (Object.values(current.data).some((rows) => rows.length) ||
        await ctx.db.query("cdfAudit").first()) {
      throw new ConvexError("CDF_RECORDS_ALREADY_EXIST");
    }

    const at = Date.now();
    const revision = 1;
    await writeCdf(ctx.db, current.rows, args.data);
    await ctx.db.insert("cdfState", { revision });
    await ctx.db.insert("cdfAudit", {
      revision,
      actor: "migration",
      kind: "import",
      targets: [],
      at,
      date: today(new Date(at)),
    });
    return { imported: true, revision };
  },
});

export const snapshot = internalQuery({
  args: {},
  handler: async (ctx) => {
    const { data, state } = await loadCdf(ctx.db);
    return { data, revision: state?.revision ?? 0 };
  },
});
