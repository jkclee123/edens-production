import { z } from "zod";
import {
  byId,
  CrewError,
  currentUser,
  doc,
  endpoint,
  insert,
  matchesSearch,
  requireUser,
  rows,
  search,
  trimmed,
} from "./shared";

interface NoticeRow {
  content: string;
  isActive: number;
  createdByUserId: string;
}

const content = z.object({ content: z.string() });
const selectNotices = `
  SELECT n.*, COALESCE(u.name, '') AS createdByCurrentName
  FROM notices n LEFT JOIN users u ON u.normalizedEmail = lower(trim(n.createdByEmail))
  WHERE n.isActive = 1
`;

export const notices = {
  list: endpoint(search, async (ctx, { search }) => {
    const [notices, user] = await Promise.all([
      rows<NoticeRow>(
        ctx.DB,
        `${selectNotices} ORDER BY n.createdAt DESC, n._creationTime DESC`
      ),
      currentUser(ctx),
    ]);
    return notices
      .filter((notice) => matchesSearch(notice.content, search))
      .map((notice) => ({
        ...doc(notice),
        canEdit: notice.createdByUserId === user?._id,
      }));
  }),
  getById: endpoint(byId, async (ctx, { id }) => {
    const [notice, user] = await Promise.all([
      ctx.DB.prepare("SELECT * FROM notices WHERE _id = ? AND isActive = 1")
        .bind(id)
        .first<NoticeRow>(),
      currentUser(ctx),
    ]);
    return (
      notice && {
        ...doc(notice),
        canEdit: notice.createdByUserId === user?._id,
      }
    );
  }),
  create: endpoint(content, async (ctx, { content }) => {
    const user = await requireUser(ctx);
    const now = Date.now();
    return insert(
      ctx.DB,
      "notices",
      {
        content: trimmed(content, "Notice content cannot be empty"),
        isActive: 1,
        createdAt: now,
        updatedAt: now,
        createdByUserId: user._id,
        createdByEmail: user.email,
      },
      now
    );
  }),
  update: endpoint(byId.merge(content), async (ctx, { id, content }) => {
    const user = await requireUser(ctx);
    const result = await ctx.DB.prepare(
      `
      UPDATE notices SET content = ?, updatedAt = ?
      WHERE _id = ? AND isActive = 1 AND createdByUserId = ?
    `
    )
      .bind(
        trimmed(content, "Notice content cannot be empty"),
        Date.now(),
        id,
        user._id
      )
      .run();
    if (!result.meta.changes) {
      const notice = await ctx.DB.prepare(
        "SELECT isActive FROM notices WHERE _id = ?"
      )
        .bind(id)
        .first<NoticeRow>();
      if (!notice?.isActive) throw new CrewError(404, "Notice not found");
      throw new CrewError(403, "You can only edit your own notices");
    }
    return id;
  }),
  remove: endpoint(byId, async (ctx, { id }) => {
    const user = await requireUser(ctx);
    const notice = await ctx.DB.prepare(
      "SELECT isActive, createdByUserId FROM notices WHERE _id = ?"
    )
      .bind(id)
      .first<NoticeRow>();
    if (!notice) throw new CrewError(404, "Notice not found");
    if (notice.createdByUserId !== user._id)
      throw new CrewError(403, "You can only delete your own notices");
    await ctx.DB.prepare(
      "UPDATE notices SET isActive = 0, updatedAt = ? WHERE _id = ? AND isActive = 1"
    )
      .bind(Date.now(), id)
      .run();
  }),
};
