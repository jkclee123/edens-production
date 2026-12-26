import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { betterAuth } from "better-auth/minimal";
import { testUtils } from "better-auth/plugins";
import { createAuth, readSession } from "../server/auth";

function localD1() {
  const sql = new Database(":memory:");
  function prepare(text, args = []) {
    const stmt = sql.query(text);
    return {
      bind: (...values) => prepare(text, values),
      first: async (column) => {
        const row = stmt.get(...args);
        return column ? (row?.[column] ?? null) : row;
      },
      all: async () => ({ results: stmt.all(...args) }),
      raw: async () => stmt.values(...args),
      run: async () => ({ success: true, meta: stmt.run(...args) }),
    };
  }
  return { sql, prepare };
}

test("Google sessions require a verified allowlisted email and preserve existing crew profiles", async () => {
  const DB = localD1();
  for (const name of ["0001_crew", "0004_auth"])
    DB.sql.exec(await Bun.file("migrations/" + name + ".sql").text());
  const env = {
    DB,
    BETTER_AUTH_URL: "https://crew.example",
    BETTER_AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(),
    AUTH_GOOGLE_ID: "local",
    AUTH_GOOGLE_SECRET: "local",
  };
  const auth = betterAuth({
    ...createAuth(env).options,
    plugins: [testUtils()],
  });
  const { test: helpers, internalAdapter } = await auth.$context;
  const email = "crew@example.org";
  const input = { email, name: "Crew", emailVerified: true };
  expect(await internalAdapter.createUser(input)).toBeNull();
  DB.sql.run("INSERT INTO crewEmails VALUES ('one', 1, ?, ?, 1, 0)", [
    email,
    email,
  ]);
  expect(
    await internalAdapter.createUser({ ...input, emailVerified: false })
  ).toBeNull();
  const saved = await internalAdapter.createUser(input);
  const { headers } = await helpers.login({ userId: saved.id });
  const request = new Request(env.BETTER_AUTH_URL, { headers });
  expect((await readSession(request, env)).user.email).toBe(email);
  DB.sql.run("UPDATE users SET name='Custom'");
  await helpers.login({ userId: saved.id });
  expect(DB.sql.query("SELECT name FROM users").all()).toEqual([
    { name: "Custom" },
  ]);
  DB.sql.run("DELETE FROM crewEmails");
  expect(await readSession(request, env)).toBeNull();
  expect(await internalAdapter.createSession(saved.id)).toBeNull();
  DB.sql.close();
});
