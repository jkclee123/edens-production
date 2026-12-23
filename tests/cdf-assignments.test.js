import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const editor = "jkclee123@gmail.com";
const firstEmail = "first@example.org";
const secondEmail = "second@example.org";
const removedEmail = "removed@example.org";
const teachers = [
  { id: "T001", name: "First Teacher", active: true },
  { id: "T002", name: "Second Teacher", active: true },
];

async function setup() {
  const t = convexTest({
    schema,
    modules: {
      "./_generated/api.js": () => import("../convex/_generated/api"),
      "./cdf.ts": () => import("../convex/cdf"),
      "./cdfAssignments.ts": () => import("../convex/cdfAssignments"),
      "./cdfMigration.ts": () => import("../convex/cdfMigration"),
      "./crewEmails.ts": () => import("../convex/crewEmails"),
      "./http.ts": () => import("../convex/http"),
    },
  });
  for (const email of [
    editor,
    firstEmail,
    secondEmail,
    "no-profile@example.org",
  ])
    await t.mutation(internal.crewEmails.add, { email });
  const users = await t.run(async (ctx) => {
    const ids = [];
    for (const normalizedEmail of [firstEmail, secondEmail, removedEmail]) {
      ids.push(
        await ctx.db.insert("users", {
          email: normalizedEmail.toUpperCase(),
          normalizedEmail,
          name: normalizedEmail,
          createdAt: 0,
          lastSeenAt: 0,
        })
      );
    }
    return ids;
  });
  await t.mutation(internal.cdfMigration.seed, {
    data: {
      students: [],
      teachers,
      timetable: [],
      lessons: [],
      historical_attendance: [],
      historical_hours: [],
    },
  });
  const list = (email = editor) =>
    t.query(internal.cdfAssignments.list, { email });
  const assign = (revision, teacherId, userId) =>
    t.mutation(internal.cdfAssignments.assign, {
      email: editor,
      revision,
      teacherId,
      userId,
    });
  return { t, users, list, assign };
}

test("assignment list and writes require the server key and an active editor", async () => {
  const { t, users, list } = await setup();
  const previousKey = process.env.CDF_SERVER_KEY;
  const key = "assignment-test-key";
  process.env.CDF_SERVER_KEY = key;
  const request = (operation, email, bearer) =>
    t.fetch("/cdf", {
      method: "POST",
      headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
      body: JSON.stringify({
        operation,
        email,
        revision: 1,
        teacherId: teachers[0].id,
        userId: users[0],
      }),
    });

  try {
    for (const operation of ["assignments", "assignTeacher"]) {
      expect((await request(operation, editor)).status).toBe(403);
      expect((await request(operation, firstEmail, key)).status).toBe(403);
      expect((await request(operation, removedEmail, key)).status).toBe(403);
    }
    const response = await request("assignments", editor.toUpperCase(), key);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect((await response.json()).users.map(({ id }) => id)).toEqual(
      users.slice(0, 2)
    );
    expect(await list()).toMatchObject({
      revision: 1,
      teachers: teachers.map((teacher) => ({
        ...teacher,
        assignedEmail: null,
      })),
    });
    const crewId = (await t.query(internal.crewEmails.list, {})).find(
      ({ email }) => email === editor
    )._id;
    await t.mutation(internal.crewEmails.remove, { id: crewId });
    expect((await request("assignments", editor, key)).status).toBe(403);
    expect((await request("assignTeacher", editor, key)).status).toBe(403);
  } finally {
    if (previousKey === undefined) delete process.env.CDF_SERVER_KEY;
    else process.env.CDF_SERVER_KEY = previousKey;
  }
});

test("assigning, replacing and unlinking maintain unique links and refresh viewer revisions", async () => {
  const {
    t,
    users: [firstUser, secondUser, removedUser],
    list,
    assign,
  } = await setup();
  const [firstTeacher, secondTeacher] = teachers.map(({ id }) => id);
  const read = (revision, email = firstEmail) =>
    t.query(internal.cdf.read, { email, previouslyEditable: false, revision });

  const before = await read();
  expect(before.data.teachers).toEqual([]);
  await expect(assign(1, "unknown", firstUser)).rejects.toThrow(
    "CDF_INVALID_ASSIGNMENT"
  );
  await expect(assign(1, firstTeacher, "invalid")).rejects.toThrow(
    "CDF_INVALID_ASSIGNMENT"
  );
  await expect(assign(1, firstTeacher, removedUser)).rejects.toThrow(
    "CDF_INVALID_ASSIGNMENT"
  );
  expect(await assign(1, firstTeacher, firstUser)).toEqual({ revision: 2 });
  expect(await assign(2, firstTeacher, firstUser)).toEqual({ revision: 2 });
  await expect(assign(2, secondTeacher, firstUser)).rejects.toThrow(
    "CDF_INVALID_ASSIGNMENT"
  );
  await expect(assign(1, firstTeacher, secondUser)).rejects.toThrow(
    "CDF_STALE_REVISION"
  );
  expect(await list()).toMatchObject({
    revision: 2,
    teachers: [
      { id: firstTeacher, assignedEmail: firstEmail },
      { id: secondTeacher, assignedEmail: null },
    ],
  });
  const linked = await read(before.revision);
  expect(linked.data.teachers).toEqual([teachers[0]]);
  expect(await read(linked.revision)).toBeNull();

  expect(await assign(2, firstTeacher, secondUser)).toEqual({ revision: 3 });
  const replaced = await read(linked.revision);
  expect(replaced.data.teachers).toEqual([]);
  expect((await read(undefined, secondEmail)).data.teachers).toEqual([
    teachers[0],
  ]);
  expect(await assign(3, secondTeacher, firstUser)).toEqual({ revision: 4 });
  const moved = await read(replaced.revision);
  expect(moved.data.teachers).toEqual([teachers[1]]);
  expect(await assign(4, secondTeacher, null)).toEqual({ revision: 5 });
  expect(await assign(5, secondTeacher, null)).toEqual({ revision: 5 });
  expect((await read(moved.revision)).data.teachers).toEqual([]);
  expect(await list()).toMatchObject({
    revision: 5,
    teachers: [
      { id: firstTeacher, assignedEmail: secondEmail },
      { id: secondTeacher, assignedEmail: null },
    ],
  });
});
