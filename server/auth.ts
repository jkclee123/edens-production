import { betterAuth } from "better-auth/minimal";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import { normalizeEmail } from "@/lib/normalizeEmail";
import { CDF_OWNER_EMAIL } from "@/lib/cdf/editor";
import type { Env } from "./env";
import * as schema from "./auth-schema";

import { isCrewEmailAllowed as isCrew, upsertCrewUser } from "./crew/users";

export function createAuth(env: Env) {
  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(drizzle(env.DB, { schema }), {
      provider: "sqlite",
      schema,
    }),
    socialProviders: {
      google: {
        clientId: env.AUTH_GOOGLE_ID,
        clientSecret: env.AUTH_GOOGLE_SECRET,
      },
    },
    disabledPaths: [
      "/update-user",
      "/change-email",
      "/delete-user",
      "/link-social",
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!user.emailVerified || !(await isCrew(env.DB, user.email)))
              return false;
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const user = await env.DB.prepare(
              "SELECT email, name, image FROM auth_user WHERE id = ? AND emailVerified = 1"
            )
              .bind(session.userId)
              .first<{ email: string; name: string; image: string | null }>();
            if (!user || !(await isCrew(env.DB, user.email))) return false;
            await upsertCrewUser(env.DB, user.email, {
              name: user.name,
              imageUrl: user.image ?? undefined,
            });
          },
        },
      },
    },
  });
}

export async function readSession(request: Request, env: Env) {
  if (!request.headers.has("cookie")) return null;
  const result = await createAuth(env).api.getSession({
    headers: request.headers,
  });
  if (!result?.user.emailVerified || !(await isCrew(env.DB, result.user.email)))
    return null;
  const email = normalizeEmail(result.user.email);
  return {
    user: { email, name: result.user.name },
    isCdfOwner: email === CDF_OWNER_EMAIL,
    expiresAt: result.session.expiresAt.getTime(),
  };
}
