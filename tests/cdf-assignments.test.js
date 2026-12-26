import { afterEach, expect, test } from "bun:test";
import { openCdf } from "./cdf-d1-fixture";
import { handleCdf } from "../server/cdf";

const endpoint = "https://example.org/api/cdf";
let fixture;
afterEach(() => fixture?.sqlite.close());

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

function setup() {
  const t = openCdf({
    crew: [owner, firstEmail, secondEmail, noProfileEmail],
    seed: { teachers },
  });
  fixture = t;
  const users = [firstEmail, secondEmail, removedEmail, owner].map(
    (normalizedEmail) =>
      t.insert("users", {
        email: normalizedEmail.toUpperCase(),
        normalizedEmail,
        name: normalizedEmail,
        createdAt: 0,
        lastSeenAt: 0,
      })
  );
  const fetchList = (email = owner) =>
    handleCdf(new Request(`${endpoint}?operation=assignments`), t.db, email);
  const fetchUpdate = (revision, userId, access, email = owner) =>
    handleCdf(
      new Request(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          operation: "updateAccountAccess",
          revision,
          userId,
          access,
        }),
      }),
      t.db,
      email
    );
  const fetchRead = (revision, email = firstEmail) => {
    const query = revision
      ? `?canEdit=false&revision=${encodeURIComponent(revision)}`
      : "";
    return handleCdf(new Request(endpoint + query), t.db, email);
  };
  const list = async (email) => (await fetchList(email)).json();
  const update = async (...args) => (await fetchUpdate(...args)).json();
  const read = async (...args) => {
    const response = await fetchRead(...args);
    return response.status === 204 ? null : response.json();
  };
  return { t, users, list, update, read, fetchList, fetchUpdate, fetchRead };
}

test("account access management requires the fixed owner on the crew", async () => {
  const { t, users, list, update, fetchList, fetchUpdate } = setup();
  await update(1, users[0], editorAccess);
  for (const email of [firstEmail, secondEmail, removedEmail]) {
    expect((await fetchList(email)).status).toBe(403);
    expect(
      (await fetchUpdate(2, users[1], teacherAccess(teachers[0].id), email))
        .status
    ).toBe(403);
  }
  const response = await fetchList(owner.toUpperCase());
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
  t.removeCrew(owner);
  expect((await fetchList(owner)).status).toBe(403);
  expect(
    (await fetchUpdate(2, users[1], teacherAccess(teachers[0].id))).status
  ).toBe(403);
});

test("switching account access preserves unique links, scope and revision history", async () => {
  const {
    t,
    users: [firstUser, secondUser, removedUser, ownerUser],
    list,
    update,
    read,
    fetchUpdate,
  } = setup();
  const [firstTeacher, secondTeacher] = teachers.map(({ id }) => id);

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
    expect((await fetchUpdate(1, user, access)).status).toBe(400);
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
  expect(
    (await fetchUpdate(2, secondUser, teacherAccess(firstTeacher))).status
  ).toBe(400);

  expect(await update(2, firstUser, teacherAccess(secondTeacher))).toEqual({
    revision: 3,
  });
  const moved = await read(linked.revision);
  expect(moved.data.teachers).toEqual([teachers[1]]);
  expect((await fetchUpdate(2, secondUser, editorAccess)).status).toBe(409);
  expect(await update(3, secondUser, teacherAccess(firstTeacher))).toEqual({
    revision: 4,
  });

  expect(
    (await fetchUpdate(4, firstUser, teacherAccess(firstTeacher))).status
  ).toBe(400);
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
  const audit = t.audit();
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
  } = setup();
  const [firstTeacher, secondTeacher, formerTeacher] = teachers.map(
    ({ id }) => id
  );
  for (const [teacherId, normalizedEmail] of [
    [firstTeacher, owner],
    [secondTeacher, removedEmail],
    [formerTeacher, noProfileEmail],
  ]) {
    t.insert("cdfTeacherAssignments", {
      teacherId,
      normalizedEmail,
    });
  }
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
  const links = t.sqlite
    .query("SELECT * FROM cdfTeacherAssignments ORDER BY normalizedEmail")
    .all();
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
    read,
    fetchRead,
  } = setup();
  await update(1, firstUser, editorAccess);
  expect((await read()).canEdit).toBe(true);
  t.removeCrew(firstEmail);
  expect((await fetchRead()).status).toBe(403);
  t.addCrew(firstEmail);
  expect(await read()).toMatchObject({
    canEdit: false,
    data: { teachers: [] },
  });
});
