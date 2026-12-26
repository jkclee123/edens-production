import { z } from "zod";
import { activeLocations, guestLocation, ordersForUser } from "./locations";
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
  matchesSearch,
  patch,
  requireUser,
  rows,
  search,
  type CrewContext,
} from "./shared";

interface GuestItem {
  _id: string;
  name: string;
  locationId: string | null;
}

const qty = z.number().int().nonnegative();
const locationId = id.optional();

async function updateItem(
  ctx: CrewContext,
  id: string,
  fields: Record<string, string | number | null>,
  remove = false
) {
  const user = await requireUser(ctx);
  const result = await patch(
    ctx.DB,
    "inventory",
    id,
    {
      ...fields,
      updatedAt: Date.now(),
      updatedByUserId: user._id,
      updatedByEmail: user.email,
    },
    true
  );
  if (result.meta.changes) return;
  if (
    remove &&
    (await ctx.DB.prepare("SELECT 1 FROM inventory WHERE _id = ?")
      .bind(id)
      .first())
  )
    return;
  throw new CrewError(404, "Inventory item not found");
}

export const inventory = {
  list: endpoint(
    search.merge(guestFlag).extend({ locationId }),
    async (ctx, args) => {
      const guest = ctx.email === null || args.guest === true;
      const selection = guest
        ? "i._id, i.name, i.locationId, i.remarks"
        : "i.*, COALESCE(u.name, '') AS updatedByCurrentName";
      const join = guest
        ? ""
        : "LEFT JOIN users u ON u.normalizedEmail = lower(trim(i.updatedByEmail))";
      const [items, locations, user] = await Promise.all([
        rows<GuestItem>(
          ctx.DB,
          `SELECT ${selection} FROM inventory i ${join} WHERE i.isActive = 1`
        ),
        activeLocations(ctx.DB),
        guest ? null : currentUser(ctx),
      ]);
      const orders = await ordersForUser(ctx.DB, user?._id);
      const noLocation = {
        location: null,
        items: [] as GuestItem[],
        order: null,
      };
      const located = locations.map((location) => ({
        location,
        items: [] as GuestItem[],
        order: orders.get(location._id) ?? null,
      }));
      const byLocation = new Map(
        located.map((group) => [group.location._id, group.items])
      );
      const filtered = items.filter((item) => {
        const filter = args.locationId;
        return (
          matchesSearch(item.name, args.search) &&
          (!filter ||
            filter === "all" ||
            (item.locationId ?? "none") === filter)
        );
      });

      for (const item of filtered) {
        (byLocation.get(item.locationId ?? "") ?? noLocation.items).push(item);
      }
      located.sort(
        (a, b) =>
          (a.order ?? Infinity) - (b.order ?? Infinity) ||
          byName(a.location, b.location)
      );

      return {
        groups: [noLocation, ...located].map(({ location, items, order }) => ({
          location:
            location && (guest ? guestLocation(location) : doc(location)),
          items: items
            .sort((a, b) => byName(a, b) || a._id.localeCompare(b._id))
            .map(doc),
          order,
        })),
        totalCount: filtered.length,
      };
    }
  ),
  getById: endpoint(byId, async ({ DB }, { id }) => {
    const item = await DB.prepare("SELECT * FROM inventory WHERE _id = ?")
      .bind(id)
      .first();
    return item && doc(item);
  }),
  create: endpoint(
    z.object({ name: z.string().optional(), qty: qty.optional(), locationId }),
    async (ctx, args) => {
      const user = await requireUser(ctx);
      const now = Date.now();
      return insert(
        ctx.DB,
        "inventory",
        {
          name: args.name ?? "",
          qty: args.qty ?? 1,
          locationId: args.locationId ?? null,
          isActive: 1,
          updatedAt: now,
          updatedByUserId: user._id,
          updatedByEmail: user.email,
        },
        now
      );
    }
  ),
  updateName: endpoint(byId.extend({ name: z.string() }), (ctx, { id, name }) =>
    updateItem(ctx, id, { name })
  ),
  updateQty: endpoint(byId.extend({ qty }), (ctx, { id, qty }) =>
    updateItem(ctx, id, { qty })
  ),
  updateRemarks: endpoint(
    byId.extend({ remarks: z.string() }),
    (ctx, { id, remarks }) => updateItem(ctx, id, { remarks })
  ),
  updateLocation: endpoint(
    byId.extend({ locationId: locationId.nullable() }),
    async (ctx, { id, locationId }) => {
      if (
        locationId &&
        !(await ctx.DB.prepare(
          "SELECT 1 FROM locations WHERE _id = ? AND isActive = 1"
        )
          .bind(locationId)
          .first())
      ) {
        throw new CrewError(404, "Location not found");
      }
      await updateItem(ctx, id, { locationId: locationId ?? null });
    }
  ),
  remove: endpoint(byId, (ctx, { id }) =>
    updateItem(ctx, id, { isActive: 0 }, true)
  ),
};
