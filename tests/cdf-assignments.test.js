import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const owner = "jkclee123@gmail.com";
const firstEmail = "first@example.org";
const secondEmail = "second@example.org";
const removedEmail = "removed@example.org";
const noProfileEmail = "no-profile@example.org";
const teachers = [
  { id: "T001", name: "First Teacher", active: true },
  { id: "T002", name: "Second Teacher", active: true },
  { id: "T003", name: "Former Teacher", active: false },
];
const teacherAccess = (teacherId) => ({ kind: "teacher", teacherId });
const editorAccess = { kind: "editor" };
const unlinked = { kind: "unlinked" };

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
  for (const email of [owner, firstEmail, secondEmail, noProfileEmail]) {
    await t.mutation(internal.crewEmails.add, { email });
  }
  const users = await t.run(async (ctx) => {
    const ids = [];
    for (const normalizedEmail of [
      firstEmail,
      secondEmail,
      removedEmail,
      owner,
    ]) {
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
  const list = (email = owner) =>
    t.query(internal.cdfAssignments.list, { email });
  const update = (revision, userId, access) =>
    t.mutation(internal.cdfAssignments.updateAccountAccess, {
      email: owner,
      revision,
      userId,
      access,
    });
  const removeCrew = async (email) => {
    const member = (await t.query(internal.crewEmails.list, {})).find(
      ({ normalizedEmail }) => normalizedEmail === email
    );
    await t.mutation(internal.crewEmails.remove, { id: member._id });
  };
  return { t, users, list, update, removeCrew };
}

test("account access management requires the server key and the fixed owner on the crew", async () => {
  const { t, users, list, update, removeCrew } = await setup();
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
        revision: 2,
        userId: users[1],
        access: teacherAccess(teachers[0].id),
      }),
    });

  try {
    await update(1, users[0], editorAccess);
    for (const operation of ["assignments", "updateAccountAccess"]) {
      expect((await request(operation, owner)).status).toBe(403);
      expect((await request(operation, firstEmail, key)).status).toBe(403);
      expect((await request(operation, secondEmail, key)).status).toBe(403);
      expect((await request(operation, removedEmail, key)).status).toBe(403);
    }
    const response = await request("assignments", owner.toUpperCase(), key);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect((await response.json()).users.map(({ id }) => id)).toEqual([
      users[0],
      users[1],
      users[3],
    ]);
    expect(await list()).toMatchObject({
      revision: 2,
      users: [
        { id: users[0], canEdit: true, isOwner: false, teacherId: null },
        { id: users[1], canEdit: false, isOwner: false, teacherId: null },
        { id: users[3], canEdit: true, isOwner: true, teacherId: null },
      ],
      teachers,
    });
    await removeCrew(owner);
    expect((await request("assignments", owner, key)).status).toBe(403);
    expect((await request("updateAccountAccess", owner, key)).status).toBe(403);
  } finally {
    if (previousKey === undefined) delete process.env.CDF_SERVER_KEY;
    else process.env.CDF_SERVER_KEY = previousKey;
  }
});

test("switching account access preserves unique links, scope and revision history", async () => {
  const {
    t,
    users: [firstUser, secondUser, removedUser, ownerUser],
    list,
    update,
  } = await setup();
  const [firstTeacher, secondTeacher] = teachers.map(({ id }) => id);
  const read = (revision, email = firstEmail) =>
    t.query(internal.cdf.read, { email, previouslyEditable: false, revision });

  const before = await read();
  expect(before.data.teachers).toEqual([]);
  for (const [user, access] of [
    [firstUser, teacherAccess("unknown")],
    ["invalid", teacherAccess(firstTeacher)],
    [removedUser, teacherAccess(firstTeacher)],
    [removedUser, editorAccess],
    [ownerUser, unlinked],
    [ownerUser, teacherAccess(firstTeacher)],
    [ownerUser, editorAccess],
  ]) {
    await expect(update(1, user, access)).rejects.toThrow(
      "CDF_INVALID_ASSIGNMENT"
    );
  }

  expect(await update(1, firstUser, teacherAccess(firstTeacher))).toEqual({
    revision: 2,
  });
  expect(await update(2, firstUser, teacherAccess(firstTeacher))).toEqual({
    revision: 2,
  });
  const linked = await read(before.revision);
  expect(linked.data.teachers).toEqual([teachers[0]]);
  expect(await read(linked.revision)).toBeNull();
  await expect(
    update(2, secondUser, teacherAccess(firstTeacher))
  ).rejects.toThrow("CDF_INVALID_ASSIGNMENT");

  expect(await update(2, firstUser, teacherAccess(secondTeacher))).toEqual({
    revision: 3,
  });
  const moved = await read(linked.revision);
  expect(moved.data.teachers).toEqual([teachers[1]]);
  await expect(update(2, secondUser, editorAccess)).rejects.toThrow(
    "CDF_STALE_REVISION"
  );
  expect(await update(3, secondUser, teacherAccess(firstTeacher))).toEqual({
    revision: 4,
  });

  await expect(
    update(4, firstUser, teacherAccess(firstTeacher))
  ).rejects.toThrow("CDF_INVALID_ASSIGNMENT");
  expect((await read()).data.teachers).toEqual([teachers[1]]);
  expect(await update(4, firstUser, editorAccess)).toEqual({ revision: 5 });
  expect(await read(moved.revision)).toMatchObject({
    canEdit: true,
    data: { teachers },
  });
  expect(await update(5, secondUser, teacherAccess(secondTeacher))).toEqual({
    revision: 6,
  });
  expect(await update(6, firstUser, teacherAccess(firstTeacher))).toEqual({
    revision: 7,
  });
  expect((await read()).data.teachers).toEqual([teachers[0]]);
  expect(await update(7, firstUser, unlinked)).toEqual({ revision: 8 });
  expect(await update(8, firstUser, unlinked)).toEqual({ revision: 8 });
  expect((await read()).data.teachers).toEqual([]);
  expect((await read(undefined, secondEmail)).data.teachers).toEqual([
    teachers[1],
  ]);

  expect(await list()).toMatchObject({
    revision: 8,
    users: [
      { id: firstUser, teacherId: null, canEdit: false },
      { id: secondUser, teacherId: secondTeacher, canEdit: false },
      { id: ownerUser, teacherId: null, canEdit: true },
    ],
  });
  const audit = await t.run((ctx) =>
    ctx.db.query("cdfAudit").withIndex("by_revision").collect()
  );
  expect(
    audit
      .slice(-4)
      .map(({ actor, kind, targets }) => ({ actor, kind, targets }))
  ).toEqual([
    {
      actor: owner,
      kind: "accountAccess",
      targets: [secondTeacher, firstEmail],
    },
    {
      actor: owner,
      kind: "teacherAssignment",
      targets: [firstTeacher, secondTeacher],
    },
    {
      actor: owner,
      kind: "accountAccess",
      targets: [firstTeacher, firstEmail],
    },
    { actor: owner, kind: "teacherAssignment", targets: [firstTeacher] },
  ]);
});

test("legacy links from the owner or accounts outside the active account list can be reclaimed", async () => {
  const {
    t,
    users: [firstUser, secondUser],
    list,
    update,
  } = await setup();
  const [firstTeacher, secondTeacher, formerTeacher] = teachers.map(
    ({ id }) => id
  );
  await t.run(async (ctx) => {
    for (const [teacherId, normalizedEmail] of [
      [firstTeacher, owner],
      [secondTeacher, removedEmail],
      [formerTeacher, noProfileEmail],
    ]) {
      await ctx.db.insert("cdfTeacherAssignments", {
        teacherId,
        normalizedEmail,
      });
    }
  });
  expect((await list()).users.map(({ teacherId }) => teacherId)).toEqual([
    null,
    null,
    null,
  ]);
  expect(await update(1, firstUser, teacherAccess(firstTeacher))).toEqual({
    revision: 2,
  });
  expect(await update(2, firstUser, teacherAccess(secondTeacher))).toEqual({
    revision: 3,
  });
  expect(await update(3, secondUser, teacherAccess(formerTeacher))).toEqual({
    revision: 4,
  });
  expect((await list()).users.map(({ teacherId }) => teacherId)).toEqual([
    secondTeacher,
    formerTeacher,
    null,
  ]);
  const links = await t.run((ctx) =>
    ctx.db.query("cdfTeacherAssignments").collect()
  );
  expect(
    links.map(({ teacherId, normalizedEmail }) => [teacherId, normalizedEmail])
  ).toEqual([
    [secondTeacher, firstEmail],
    [formerTeacher, secondEmail],
  ]);
});

test("removing and re-adding a crew member does not restore CDF editor access", async () => {
  const {
    t,
    users: [firstUser],
    update,
    removeCrew,
  } = await setup();
  const read = () => t.query(internal.cdf.read, { email: firstEmail });
  await update(1, firstUser, editorAccess);
  expect((await read()).canEdit).toBe(true);
  await removeCrew(firstEmail);
  await expect(read()).rejects.toThrow("CDF_FORBIDDEN");
  await t.mutation(internal.crewEmails.add, { email: firstEmail });
  expect(await read()).toMatchObject({
    canEdit: false,
    data: { teachers: [] },
  });
});
