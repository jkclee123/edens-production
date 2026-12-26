import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import {
  byId,
  byName,
  CrewError,
  currentUser,
  doc,
  endpoint,
  guestFlag,
  id,
  insert,
  noArgs,
  patch,
  requireUser,
  rows,
  trimmed,
} from "./shared";

interface LocationRow {
  _id: string;
  _creationTime: number;
  name: string;
  createdAt: number;
  isActive: number;
}

export function activeLocations(db: D1Database) {
  return rows<LocationRow>(
    db,
    "SELECT * FROM locations WHERE isActive = 1 ORDER BY _creationTime"
  );
}

export function guestLocation({ _id, name }: LocationRow) {
  return { _id, name };
}

export const locations = {
  list: endpoint(guestFlag, async ({ DB, email }, { guest }) => {
    const list = await activeLocations(DB);
    return email === null || guest ? list.map(guestLocation) : list.map(doc);
  }),
  getById: endpoint(byId, async ({ DB }, { id }) => {
    const location = await DB.prepare("SELECT * FROM locations WHERE _id = ?")
      .bind(id)
      .first<LocationRow>();
    return location && doc(location);
  }),
  create: endpoint(z.object({ name: z.string() }), async (ctx, { name }) => {
    await requireUser(ctx);
    const now = Date.now();
    return insert(
      ctx.DB,
      "locations",
      {
        name: trimmed(name, "Location name cannot be empty"),
        createdAt: now,
        isActive: 1,
      },
      now
    );
  }),
  update: endpoint(
    byId.extend({ name: z.string() }),
    async (ctx, { id, name }) => {
      await requireUser(ctx);
      const result = await patch(ctx.DB, "locations", id, {
        name: trimmed(name, "Location name cannot be empty"),
      });
      if (!result.meta.changes) throw new CrewError(404, "Location not found");
    }
  ),
  remove: endpoint(byId, async (ctx, { id }) => {
    await requireUser(ctx);
    const result = await patch(ctx.DB, "locations", id, { isActive: 0 });
    if (!result.meta.changes) throw new CrewError(404, "Location not found");
  }),
};

export async function ordersForUser(
  db: D1Database,
  userId: string | undefined
) {
  const orders =
    userId === undefined
      ? []
      : await rows<{ locationId: string; order: number }>(
          db,
          'SELECT locationId, "order" FROM locationOrders WHERE userId = ?',
          userId
        );
  return new Map(orders.map(({ locationId, order }) => [locationId, order]));
}

function saveOrder(
  db: D1Database,
  userId: string,
  locationId: string,
  order: number,
  now: number
) {
  return db
    .prepare(
      `
    INSERT INTO locationOrders (_id, _creationTime, userId, locationId, "order", updatedAt)
    SELECT ?, ?, ?, _id, ?, ? FROM locations WHERE _id = ? AND isActive = 1
    ON CONFLICT (userId, locationId) DO UPDATE SET "order" = excluded."order", updatedAt = excluded.updatedAt
    RETURNING _id
  `
    )
    .bind(crypto.randomUUID(), now, userId, order, now, locationId);
}

export const locationOrders = {
  listWithOrders: endpoint(noArgs, async (ctx) => {
    const [locations, user] = await Promise.all([
      activeLocations(ctx.DB),
      currentUser(ctx),
    ]);
    const orders = await ordersForUser(ctx.DB, user?._id);
    return locations.sort(byName).map((location) => ({
      location: doc(location),
      order: orders.get(location._id) ?? null,
    }));
  }),
  upsert: endpoint(
    z.object({ locationId: id, order: z.number().int() }),
    async (ctx, { locationId, order }) => {
      const user = await requireUser(ctx);
      const result = await saveOrder(
        ctx.DB,
        user._id,
        locationId,
        order,
        Date.now()
      ).first<string>("_id");
      if (result === null) throw new CrewError(404, "Location not found");
      return result;
    }
  ),
  remove: endpoint(
    z.object({ locationId: id }),
    async (ctx, { locationId }) => {
      const user = await requireUser(ctx);
      await ctx.DB.prepare(
        "DELETE FROM locationOrders WHERE userId = ? AND locationId = ?"
      )
        .bind(user._id, locationId)
        .run();
    }
  ),
  batchUpdateOrder: endpoint(
    z.object({ locationIds: z.array(id) }),
    async (ctx, { locationIds }) => {
      const user = await requireUser(ctx);
      const now = Date.now();
      if (locationIds.length > 0) {
        await ctx.DB.batch(
          locationIds.map((id, order) =>
            saveOrder(ctx.DB, user._id, id, order, now)
          )
        );
      }
    }
  ),
};
