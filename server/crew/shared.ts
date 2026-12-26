import type { D1Database, R2Bucket } from "@cloudflare/workers-types";
import { z } from "zod";
import { normalizeEmail } from "../../lib/normalizeEmail";

export { normalizeEmail };

export interface CrewEnv {
  DB: D1Database;
  PHOTOS: R2Bucket;
}

export type CrewContext = CrewEnv & { email: string | null };
type Table = "users" | "locations" | "inventory" | "notices" | "todos";
type SqlValue = string | number | null;

export interface UserRow {
  _id: string;
  _creationTime: number;
  email: string;
  normalizedEmail: string;
  name: string;
  imageUrl: string | null;
  createdAt: number;
  lastSeenAt: number;
}

export class CrewError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

export function endpoint<Schema extends z.ZodType>(
  schema: Schema,
  handler: (context: CrewContext, args: z.output<Schema>) => unknown
) {
  return (context: CrewContext, args: unknown) =>
    handler(context, schema.parse(args));
}

export const noArgs = z.object({});
export const id = z.string().min(1);
export const byId = z.object({ id });
export const guestFlag = z.object({ guest: z.boolean().optional() });
export const search = z.object({ search: z.string().optional() });

export function currentUser({ DB, email }: CrewContext) {
  if (email === null) return Promise.resolve(null);
  return DB.prepare("SELECT * FROM users WHERE normalizedEmail = ?")
    .bind(normalizeEmail(email))
    .first<UserRow>();
}

export async function requireUser(context: CrewContext) {
  const user = await currentUser(context);
  if (!user)
    throw new CrewError(403, "User profile not found. Please sign in again.");
  return user;
}

export function trimmed(value: string, error: string) {
  const result = value.trim();
  if (!result) throw new CrewError(400, error);
  return result;
}

export async function rows<T>(
  db: D1Database,
  sql: string,
  ...bindings: SqlValue[]
) {
  return (
    await db
      .prepare(sql)
      .bind(...bindings)
      .all<T>()
  ).results;
}

export function doc<T extends object>(row: T) {
  return Object.fromEntries(
    Object.entries(row)
      .filter(([, value]) => value !== null)
      .map(([key, value]) => [key, key === "isActive" ? value === 1 : value])
  );
}

export async function insert(
  db: D1Database,
  table: Table,
  fields: Record<string, SqlValue>,
  now: number
) {
  const row = { _id: crypto.randomUUID(), _creationTime: now, ...fields };
  const columns = Object.keys(row);
  await db
    .prepare(
      `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
    )
    .bind(...Object.values(row))
    .run();
  return row._id;
}

export async function patch(
  db: D1Database,
  table: Table,
  id: string,
  fields: Record<string, SqlValue>,
  activeOnly = false
) {
  const assignments = Object.keys(fields)
    .map((key) => `${key} = ?`)
    .join(", ");
  return db
    .prepare(
      `UPDATE ${table} SET ${assignments} WHERE _id = ?${activeOnly ? " AND isActive = 1" : ""}`
    )
    .bind(...Object.values(fields), id)
    .run();
}

export function byName(a: { name: string }, b: { name: string }) {
  return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
}

export function matchesSearch(value: string, query: string | undefined) {
  return value.toLowerCase().includes(query?.trim().toLowerCase() ?? "");
}
