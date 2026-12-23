import { afterEach, expect, mock, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

let signedIn;
mock.module("@/auth", () => ({ auth: async () => signedIn }));
const { GET, POST } = await import("../app/api/cdf/route");

const editor = "jkclee123@gmail.com";
const viewer = "viewer@example.org";
const key = "test-only";
const origin = "https://example.org";
const env = {
  CDF_SERVER_KEY: process.env.CDF_SERVER_KEY,
  NEXT_PUBLIC_CONVEX_URL: process.env.NEXT_PUBLIC_CONVEX_URL,
};
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  signedIn = undefined;
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const data = {
  students: [],
  teachers: [],
  lessons: [],
  timetable: [],
  historical_attendance: [],
  historical_hours: [],
};
const edit = {
  kind: "teacher",
  value: { id: "T001", name: "Teacher", active: true },
};

async function setup() {
  const t = convexTest(schema, {
    "./_generated/api.js": () => import("../convex/_generated/api"),
    "./cdf.ts": () => import("../convex/cdf"),
    "./cdfMigration.ts": () => import("../convex/cdfMigration"),
    "./crewEmails.ts": () => import("../convex/crewEmails"),
    "./http.ts": () => import("../convex/http"),
  });
  process.env.CDF_SERVER_KEY = key;
  process.env.NEXT_PUBLIC_CONVEX_URL = "https://example.convex.cloud";
  globalThis.fetch = (url, options) => {
    expect(url).toBe("https://example.convex.site/cdf");
    return t.fetch("/cdf", options);
  };
  for (const email of [editor, viewer])
    await t.mutation(internal.crewEmails.add, { email });
  await t.mutation(internal.cdfMigration.seed, { data });
  return t;
}

function save(overrides = {}, from = origin) {
  return POST(
    new Request(origin + "/api/cdf", {
      method: "POST",
      headers: { "content-type": "application/json", origin: from },
      body: JSON.stringify({ change: edit, revision: 1, ...overrides }),
    })
  );
}
const read = () => GET(new Request(origin + "/api/cdf"));

test("CDF enforces both server credentials and active crew membership", async () => {
  const t = await setup();
  expect((await read()).status).toBe(401);
  expect(
    (
      await t.fetch("/cdf", {
        method: "POST",
        body: JSON.stringify({ operation: "read", email: editor }),
      })
    ).status
  ).toBe(403);
  signedIn = { user: { email: "outsider@example.org" } };
  expect((await read()).status).toBe(403);
  signedIn = { user: { email: viewer } };
  const response = await read();
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect((await response.json()).canEdit).toBe(false);
  expect((await save({ email: editor, canEdit: true })).status).toBe(403);
  const poll = () => GET(new Request(origin + "/api/cdf?revision=1&canEdit=false"));
  expect((await poll()).status).toBe(204);
  signedIn = { user: { email: editor } };
  expect((await (await poll()).json()).canEdit).toBe(true);
  signedIn = { user: { email: viewer } };
  const viewerId = (await t.query(internal.crewEmails.list, {})).find(
    (r) => r.email === viewer
  )._id;
  await t.mutation(internal.crewEmails.remove, { id: viewerId });
  expect((await read()).status).toBe(403);
  expect((await poll()).status).toBe(403);
});

test("only the editor can save, and stale saves and reimports cannot erase changes", async () => {
  const t = await setup();
  signedIn = { user: { email: editor.toUpperCase() } };
  expect((await (await read()).json()).canEdit).toBe(true);
  expect((await save({}, "https://another.example.org")).status).toBe(403);
  expect(
    (await t.mutation(internal.cdfMigration.seed, { data })).imported
  ).toBe(false);
  expect((await save()).status).toBe(200);
  expect((await save()).status).toBe(409);
  await expect(
    t.mutation(internal.cdfMigration.seed, { data })
  ).rejects.toThrow();
  const result = await (await read()).json();
  expect(result.revision).toBe(2);
  expect(result.data.teachers).toEqual([edit.value]);
  const audit = await t.run((ctx) => ctx.db.query("cdfAudit").collect());
  expect(audit.map((r) => r.actor)).toEqual(["migration", editor]);
});
