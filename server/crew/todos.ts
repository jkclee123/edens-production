import { z } from "zod";
import { photoActions, photoUrl } from "./photos";
import {
  byId,
  CrewError,
  currentUser,
  doc,
  endpoint,
  insert,
  matchesSearch,
  patch,
  requireUser,
  rows,
  search,
  trimmed,
  type CrewContext,
  type UserRow,
} from "./shared";

const statuses = ["NOT_STARTED", "IN_PROGRESS", "REVIEW", "DONE"] as const;
const priorities = ["CRITICAL", "URGENT", "MEDIUM_URGENT", "LOW"] as const;
const defaultReminderTime = "07:00";
const hourMs = 60 * 60 * 1000;
const fields = z.object({
  name: z.string(),
  status: z.enum(statuses).optional(),
  remarks: z.string().optional(),
  reminderDate: z.number().finite().nullable().optional(),
  reminderTime: z
    .string()
    .length(5)
    .regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/)
    .optional(),
  priority: z.enum([...priorities, ""]).optional(),
  assigneeId: z.string().optional(),
});
type Fields = Partial<z.output<typeof fields>>;

interface TodoRow {
  _id: string;
  name: string;
  status: (typeof statuses)[number];
  isActive: number;
  assigneeId: string | null;
  priority: (typeof priorities)[number] | null;
  reminderDate: number | null;
  reminderTime: string | null;
  createdAt: number;
  photoId: string | null;
}

const selectTodos = `
  SELECT t.*, COALESCE(u.name, '') AS createdByCurrentName
  FROM todos t LEFT JOIN users u ON u.normalizedEmail = lower(trim(t.createdByEmail))
  WHERE t.isActive = 1
`;

function enrich(todo: TodoRow) {
  return {
    ...doc({ ...todo, reminderTime: effectiveReminderTime(todo) }),
    canEdit: true,
    canDelete: true,
    photoUrl: todo.photoId === null ? null : photoUrl(todo.photoId),
  };
}

function effectiveReminderTime(todo: TodoRow) {
  return todo.reminderDate === null
    ? null
    : (todo.reminderTime ?? defaultReminderTime);
}

function reminderDay(date: number | null) {
  return date === null
    ? Infinity
    : Math.floor((date + 8 * hourMs) / (24 * hourMs));
}

function priorityRank(priority: TodoRow["priority"]) {
  return priority === null ? priorities.length : priorities.indexOf(priority);
}

async function taskFields(ctx: CrewContext, args: Fields) {
  const result: Record<string, string | number | null> = {};
  if (args.name !== undefined)
    result.name = trimmed(args.name, "Task name cannot be empty");
  if (args.status !== undefined) result.status = args.status;
  if (args.remarks !== undefined) result.remarks = args.remarks.trim() || null;
  if (args.reminderTime !== undefined && args.reminderDate == null)
    throw new CrewError(400, "Reminder time requires a reminder date");
  if (args.reminderDate !== undefined) {
    result.reminderDate = args.reminderDate;
    result.reminderTime = args.reminderTime ?? null;
  }
  if (args.priority !== undefined) result.priority = args.priority || null;
  if (args.assigneeId !== undefined) {
    const user = args.assigneeId
      ? await ctx.DB.prepare(
          "SELECT _id, name, imageUrl FROM users WHERE _id = ?"
        )
          .bind(args.assigneeId)
          .first<UserRow>()
      : null;
    if (user || !args.assigneeId) {
      result.assigneeId = user?._id ?? null;
      result.assigneeName = user?.name ?? null;
      result.assigneeImageUrl = user?.imageUrl ?? null;
    }
  }
  return result;
}

export const todos = {
  ...photoActions,
  list: endpoint(
    search.extend({
      status: z.array(z.string()).optional(),
      assigneeId: z.string().optional(),
    }),
    async (ctx, args) => {
      const [todos, user] = await Promise.all([
        rows<TodoRow>(
          ctx.DB,
          `${selectTodos} AND t.parentId IS NULL ORDER BY t._creationTime DESC`
        ),
        currentUser(ctx),
      ]);
      const statusFilter = args.status && new Set(args.status);
      const filtered = todos.filter(
        (todo) =>
          matchesSearch(todo.name, args.search) &&
          (!statusFilter || statusFilter.has(todo.status)) &&
          (!args.assigneeId || args.assigneeId === todo.assigneeId)
      );
      filtered.sort((a, b) => {
        const mine =
          Number(b.assigneeId === user?._id) -
          Number(a.assigneeId === user?._id);
        return (
          mine ||
          priorityRank(a.priority) - priorityRank(b.priority) ||
          reminderDay(a.reminderDate) - reminderDay(b.reminderDate) ||
          (effectiveReminderTime(a) ?? "").localeCompare(
            effectiveReminderTime(b) ?? ""
          ) ||
          (a.reminderDate ?? Infinity) - (b.reminderDate ?? Infinity) ||
          b.createdAt - a.createdAt
        );
      });

      const groups: Partial<
        Record<TodoRow["status"], ReturnType<typeof enrich>[]>
      > = {
        NOT_STARTED: [],
        DONE: [],
      };
      for (const todo of filtered)
        (groups[todo.status] ??= []).push(enrich(todo));
      return { groups, total: filtered.length };
    }
  ),
  getById: endpoint(byId, async ({ DB }, { id }) => {
    const todo = await DB.prepare(`${selectTodos} AND t._id = ?`)
      .bind(id)
      .first<TodoRow>();
    return todo && enrich(todo);
  }),
  create: endpoint(fields, async (ctx, args) => {
    const user = await requireUser(ctx);
    const now = Date.now();
    return insert(
      ctx.DB,
      "todos",
      {
        status: "NOT_STARTED",
        ...(await taskFields(ctx, args)),
        isActive: 1,
        createdAt: now,
        updatedAt: now,
        createdByUserId: user._id,
        createdByEmail: user.email,
      },
      now
    );
  }),
  update: endpoint(
    byId.merge(fields.partial()),
    async (ctx, { id, ...args }) => {
      await requireUser(ctx);
      const result = await patch(
        ctx.DB,
        "todos",
        id,
        {
          ...(await taskFields(ctx, args)),
          updatedAt: Date.now(),
        },
        true
      );
      if (!result.meta.changes) throw new CrewError(404, "Task not found");
      return id;
    }
  ),
};
