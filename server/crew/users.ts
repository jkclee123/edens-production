import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import {
  byId,
  CrewError,
  currentUser,
  doc,
  endpoint,
  noArgs,
  normalizeEmail,
  patch,
  requireUser,
  rows,
  trimmed,
  type UserRow,
} from "./shared";

export async function isCrewEmailAllowed(db: D1Database, email: string) {
  return (
    (await db
      .prepare("SELECT 1 FROM crewEmails WHERE normalizedEmail = ?")
      .bind(normalizeEmail(email))
      .first()) !== null
  );
}

export async function upsertCrewUser(
  db: D1Database,
  email: string,
  profile: { name: string; imageUrl?: string }
) {
  const now = Date.now();
  const user = await db
    .prepare(
      `
    INSERT INTO users (_id, _creationTime, email, normalizedEmail, name, imageUrl, createdAt, lastSeenAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (normalizedEmail) DO UPDATE SET
      lastSeenAt = excluded.lastSeenAt,
      name = COALESCE(NULLIF(users.name, ''), ?),
      imageUrl = COALESCE(excluded.imageUrl, users.imageUrl)
    RETURNING _id
  `
    )
    .bind(
      crypto.randomUUID(),
      now,
      email,
      normalizeEmail(email),
      profile.name || email.split("@")[0],
      profile.imageUrl ?? null,
      now,
      now,
      profile.name
    )
    .first<string>("_id");
  if (user === null) throw new Error("User upsert returned no ID");
  return user;
}

export const users = {
  getCurrent: endpoint(noArgs, async (ctx) => {
    const user = await currentUser(ctx);
    return user && doc(user);
  }),
  getById: endpoint(byId, async ({ DB }, { id }) => {
    const user = await DB.prepare("SELECT * FROM users WHERE _id = ?")
      .bind(id)
      .first<UserRow>();
    return user && doc(user);
  }),
  list: endpoint(noArgs, async ({ DB }) =>
    (
      await rows<UserRow>(DB, "SELECT * FROM users ORDER BY _creationTime DESC")
    ).map(doc)
  ),
  upsert: endpoint(
    z.object({ name: z.string(), imageUrl: z.string().optional() }),
    (ctx, profile) => {
      if (ctx.email === null)
        throw new CrewError(401, "Authentication required");
      return upsertCrewUser(ctx.DB, ctx.email, profile);
    }
  ),
  updateName: endpoint(
    z.object({ name: z.string() }),
    async (ctx, { name }) => {
      const user = await requireUser(ctx);
      await patch(ctx.DB, "users", user._id, {
        name: trimmed(name, "Name cannot be empty"),
      });
    }
  ),
};

export const crewEmails = {
  isAllowed: endpoint(
    noArgs,
    (ctx) => ctx.email !== null && isCrewEmailAllowed(ctx.DB, ctx.email)
  ),
};
