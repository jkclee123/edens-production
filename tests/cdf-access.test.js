import { afterEach, expect, mock, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { week, totals } from "../lib/cdf/engine";

let signedIn;
mock.module("@/auth", () => ({ auth: async () => signedIn }));
const { GET, POST } = await import("../app/api/cdf/route");

const editor = "jkclee123@gmail.com";
const viewer = "viewer@example.org";
const alternateViewer = "alternate@example.org";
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

async function setup(seed = data, transactionLimits) {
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
    transactionLimits,
  });
  process.env.CDF_SERVER_KEY = key;
  process.env.NEXT_PUBLIC_CONVEX_URL = "https://example.convex.cloud";
  globalThis.fetch = (url, options) => {
    expect(url).toBe("https://example.convex.site/cdf");
    return t.fetch("/cdf", options);
  };
  for (const email of [editor, viewer, alternateViewer])
    await t.mutation(internal.crewEmails.add, { email });
  await t.mutation(internal.cdfMigration.seed, { data: seed });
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
const read = (query = "") => GET(new Request(origin + "/api/cdf" + query));

test("push operations only forward owner requests from this origin", async () => {
  process.env.CDF_SERVER_KEY = key;
  process.env.NEXT_PUBLIC_CONVEX_URL = "https://example.convex.cloud";
  const forwarded = [];
  globalThis.fetch = async (url, options) => {
    expect(url).toBe("https://example.convex.site/cdf");
    expect(options.headers.Authorization).toBe(`Bearer ${key}`);
    forwarded.push(JSON.parse(options.body));
    return Response.json({ ok: true });
  };
  const endpoint = "https://web.push.apple.com/example";
  const subscription = { endpoint, keys: { auth: "auth", p256dh: "key" } };
  for (const input of [
    { operation: "pushSettings" },
    { operation: "pushSubscribe", subscription },
    { operation: "pushUnsubscribe", endpoint },
    { operation: "pushTest", endpoint },
  ]) {
    const request = { ...input, revision: undefined, email: editor };
    signedIn = undefined;
    expect((await save(request)).status).toBe(401);
    signedIn = { user: { email: viewer } };
    expect((await save(request)).status).toBe(403);
    signedIn = { user: { email: editor.toUpperCase() } };
    expect((await save(request, "https://elsewhere.org")).status).toBe(403);
    expect(forwarded).toHaveLength(0);
    const result = await save({ ...request, email: viewer });
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toContain("no-store");
    expect(forwarded.pop()).toEqual({ ...input, email: editor });
  }
});

test("the settings API uses the session for assignments and enforces same-origin writes", async () => {
  const t = await setup({ ...data, teachers: [edit.value] });
  const userId = await t.run((ctx) =>
    ctx.db.insert("users", {
      name: "Viewer",
      email: viewer,
      normalizedEmail: viewer,
      createdAt: 1,
      lastSeenAt: 1,
    })
  );
  const list = () => read(`?operation=assignments&email=${editor}`);
  const update = (access, revision = 1, from = origin) =>
    save(
      {
        operation: "updateAccountAccess",
        email: editor,
        access,
        userId,
        revision,
        change: undefined,
      },
      from
    );
  const link = { kind: "teacher", teacherId: edit.value.id };
  signedIn = { user: { email: viewer } };
  expect((await list()).status).toBe(403);
  expect((await update(link)).status).toBe(403);
  const before = await (await read()).json();
  expect(before.data.teachers).toEqual([]);

  signedIn = { user: { email: editor } };
  expect((await (await list()).json()).users[0].id).toBe(userId);
  expect((await update(link, 1, "https://other.example.org")).status).toBe(403);
  expect((await update({ kind: "teacher" })).status).toBe(400);
  expect((await update({ kind: "owner" })).status).toBe(400);
  expect(await (await update(link)).json()).toEqual({ revision: 2 });
  expect((await (await list()).json()).users[0].teacherId).toBe(edit.value.id);

  signedIn = { user: { email: viewer } };
  const updated = await read(
    `?canEdit=false&revision=${encodeURIComponent(before.revision)}`
  );
  expect((await updated.json()).data.teachers).toEqual([edit.value]);
});

test("granted editors can edit all CDF records and lose that access when switched back to a teacher", async () => {
  const teacher = { id: "T002", name: "Other teacher", active: true };
  const t = await setup({ ...data, teachers: [edit.value, teacher] });
  const userId = await t.run((ctx) =>
    ctx.db.insert("users", {
      name: "Viewer",
      email: viewer,
      normalizedEmail: viewer,
      createdAt: 1,
      lastSeenAt: 1,
    })
  );
  const update = (revision, access) =>
    save({ operation: "updateAccountAccess", userId, revision, access });
  signedIn = { user: { email: editor } };
  expect((await update(1, { kind: "editor" })).status).toBe(200);

  signedIn = { user: { email: viewer } };
  expect(
    await (await read("?revision=viewer::1&canEdit=false&delta=1")).json()
  ).toEqual({
    data: { ...data, teachers: [edit.value, teacher] },
    revision: 2,
    canEdit: true,
  });
  expect((await read("?operation=assignments")).status).toBe(403);
  expect((await update(2, { kind: "unlinked" })).status).toBe(403);
  const updateTeacher = {
    kind: "teacher",
    value: { ...teacher, name: "Renamed" },
  };
  expect((await save({ revision: 2, change: updateTeacher })).status).toBe(200);
  expect((await (await read()).json()).data.teachers).toEqual([
    edit.value,
    updateTeacher.value,
  ]);

  signedIn = { user: { email: editor } };
  const teacherAccess = { kind: "teacher", teacherId: edit.value.id };
  expect((await update(2, teacherAccess)).status).toBe(409);
  expect(await (await update(3, teacherAccess)).json()).toEqual({ revision: 4 });

  signedIn = { user: { email: viewer } };
  expect(await (await read("?revision=3&canEdit=true&delta=1")).json()).toEqual(
    {
      data: { ...data, teachers: [edit.value] },
      revision: "viewer:T001:4",
      canEdit: false,
    }
  );
  expect((await save({ revision: 4, change: updateTeacher })).status).toBe(403);
});

test("the web API blocks unfiltered viewer snapshots from an older backend", async () => {
  await setup();
  signedIn = { user: { email: viewer } };
  globalThis.fetch = async () =>
    Response.json({
      data: { teachers: [edit.value] },
      revision: 1,
      canEdit: false,
    });
  const response = await read();
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain(edit.value.id);
});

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
  const snapshot = await response.json();
  expect(snapshot).toEqual({ data, revision: "viewer::1", canEdit: false });
  expect((await save({ email: editor, canEdit: true })).status).toBe(403);
  const poll = () => read(`?revision=${snapshot.revision}&canEdit=false`);
  expect((await poll()).status).toBe(204);
  expect(await (await read("?revision=1&canEdit=false")).json()).toEqual(
    snapshot
  );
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

test("opted-in polls coalesce position-based changes and check access on every request", async () => {
  const original = { id: "T000", name: "Unchanged", active: true };
  const t = await setup({ ...data, teachers: [original] });
  signedIn = { user: { email: editor } };
  const update = { kind: "teacher", value: { ...edit.value, name: "Updated" } };
  expect((await save()).status).toBe(200);
  expect((await save({ revision: 2, change: update })).status).toBe(200);
  expect((await save({ revision: 3, change: update })).status).toBe(200);

  const query = "?revision=1&canEdit=true&delta=1";
  const response = await read(query);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({
    revision: 4,
    canEdit: true,
    delta: { teachers: [{ position: 1, value: update.value }] },
  });
  expect(await (await read("?revision=3&canEdit=true&delta=1")).json()).toEqual(
    {
      revision: 4,
      canEdit: true,
      delta: {},
    }
  );
  expect((await read("?revision=4&canEdit=true&delta=1")).status).toBe(204);
  const full = {
    data: { ...data, teachers: [original, update.value] },
    revision: 4,
  };
  expect(await (await read("?revision=1&canEdit=true")).json()).toEqual({
    ...full,
    canEdit: true,
  });
  expect(await (await read("?revision=7&canEdit=true&delta=1")).json()).toEqual(
    { ...full, canEdit: true }
  );
  signedIn = { user: { email: viewer } };
  expect(await (await read(query)).json()).toEqual({
    data,
    revision: "viewer::4",
    canEdit: false,
  });
  const viewerId = (await t.query(internal.crewEmails.list, {})).find(
    (r) => r.email === viewer
  )._id;
  await t.mutation(internal.crewEmails.remove, { id: viewerId });
  expect((await read("?revision=1&canEdit=false&delta=1")).status).toBe(403);
});

test("older revisions receive a full snapshot when revision tracking starts on existing data", async () => {
  const t = await setup();
  await t.run(async (ctx) => {
    const state = await ctx.db.query("cdfState").unique();
    await ctx.db.patch("cdfState", state._id, { revision: 5 });
    await ctx.db.insert("cdfTeachers", { position: 0, value: edit.value });
  });
  signedIn = { user: { email: editor } };
  const initial = await (await read("?revision=4&canEdit=true&delta=1")).json();
  expect(initial).toEqual({
    data: { ...data, teachers: [edit.value] },
    revision: 5,
    canEdit: true,
  });
  const change = { kind: "teacher", value: { ...edit.value, name: "Renamed" } };
  expect((await save({ revision: 5, change })).status).toBe(200);
  expect(await (await read("?revision=4&canEdit=true&delta=1")).json()).toEqual(
    {
      data: { ...data, teachers: [change.value] },
      revision: 6,
      canEdit: true,
    }
  );
  expect(await (await read("?revision=5&canEdit=true&delta=1")).json()).toEqual(
    {
      revision: 6,
      canEdit: true,
      delta: { teachers: [{ position: 0, value: change.value }] },
    }
  );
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

const lessonDate = "2026-12-08";
const otherDate = "2026-12-09";
const student = { id: "S001", name: "Student", active: true, grade: "P1" };

function slot(class_id, start, end, students) {
  return {
    class_id,
    day: "Tue",
    start,
    end,
    students,
    teacher: edit.value.id,
    subject: "Math",
    from: "2026-12-01",
    until: null,
  };
}

function lesson(class_id, date, start, end, attendance) {
  return {
    id: `${date}:${class_id}`,
    class_id,
    date,
    start,
    end,
    attendance,
    subject: "Math",
    scheduled_teacher: edit.value.id,
    cancelled: false,
  };
}

const attendanceTeacher = { id: "T002", name: "Substitute", active: true };
const secondStudent = { ...student, id: "S002", name: "Second student" };
const outsideStudent = { ...student, id: "S003", name: "Other roster" };
const plannedSlot = slot("C1", "09:00", "10:00", [
  student.id,
  secondStudent.id,
]);
const substitutedLesson = {
  ...lesson("C2", lessonDate, "10:15", "11:15", {
    [outsideStudent.id]: "出席",
  }),
  actual_teacher: attendanceTeacher.id,
  notes: "Private substitution note",
};
const cancelledLesson = {
  ...lesson("C3", lessonDate, "11:15", "12:15", { [student.id]: null }),
  cancelled: true,
};
const historicalHours = {
  teacher_id: attendanceTeacher.id,
  date: lessonDate,
  hours: 1,
};

async function setupAttendance(assignSubstitute = true) {
  const t = await setup({
    ...data,
    teachers: [edit.value, attendanceTeacher],
    students: [student, secondStudent, outsideStudent],
    timetable: [plannedSlot, slot("C4", "12:15", "13:15", [])],
    lessons: [substitutedLesson, cancelledLesson],
    historical_hours: [historicalHours],
  });
  await t.run(async (ctx) => {
    await ctx.db.insert("cdfTeacherAssignments", {
      teacherId: edit.value.id,
      normalizedEmail: viewer,
    });
    if (assignSubstitute) {
      await ctx.db.insert("cdfTeacherAssignments", {
        teacherId: attendanceTeacher.id,
        normalizedEmail: alternateViewer,
      });
    }
  });
  return t;
}

function recordAttendance(overrides = {}, from = origin) {
  return save(
    {
      operation: "recordAttendance",
      revision: "viewer:T001:1",
      date: lessonDate,
      lessonId: `${lessonDate}:${plannedSlot.class_id}`,
      attendance: { [student.id]: "出席", [secondStudent.id]: null },
      change: undefined,
      ...overrides,
    },
    from
  );
}

test("teacher and editor closure saves reject paid marks and preserve unmarked students", async () => {
  await setupAttendance();
  signedIn = { user: { email: viewer } };
  const mixed = await recordAttendance({
    attendance: { [student.id]: "天氣", [secondStudent.id]: "出席" },
  });
  expect(mixed.status).toBe(400);
  expect((await mixed.json()).error).toMatch(/假期或天氣停課/);
  expect(
    (await recordAttendance({
      attendance: { [student.id]: "天氣", [secondStudent.id]: null },
    })).status
  ).toBe(200);
  const teacherData = (await (await read()).json()).data;
  const recorded = teacherData.lessons.find(({ class_id }) => class_id === "C1");
  expect(recorded.attendance).toEqual({ [student.id]: "天氣", [secondStudent.id]: null });
  expect(totals(teacherData, "2026-12")[0].hours).toBe(0);

  signedIn = { user: { email: editor } };
  const saveClosure = (mark) => save({
    revision: 2,
    change: {
      kind: "lesson",
      value: { ...recorded, attendance: { [student.id]: "假期", [secondStudent.id]: mark } },
    },
  });
  const mixedEdit = await saveClosure("缺席");
  expect(mixedEdit.status).toBe(400);
  expect((await mixedEdit.json()).error).toMatch(/假期或天氣停課/);
  expect((await saveClosure("假期")).status).toBe(200);
  const editorData = (await (await read()).json()).data;
  expect(editorData.lessons.find(({ id }) => id === recorded.id).attendance).toEqual({
    [student.id]: "假期",
    [secondStudent.id]: "假期",
  });
});

test("assigned teachers record planned and substitute attendance using canonical lesson metadata", async () => {
  const t = await setupAttendance();
  signedIn = { user: { email: ` ${viewer.toUpperCase()} ` } };
  const before = await (await read()).json();
  const { planned, ...expectedLesson } = week(before.data, "2026-12-07").find(
    ({ class_id }) => class_id === plannedSlot.class_id
  );
  expect(planned).toBe(true);
  const plannedResponse = await recordAttendance({
    revision: before.revision,
    attendance: { [secondStudent.id]: null, [student.id]: "出席" },
  });
  expect(plannedResponse.status).toBe(200);
  expect(await plannedResponse.json()).toEqual({ ok: true });
  expect((await recordAttendance({ revision: before.revision })).status).toBe(
    409
  );
  const savedPlan = (await (await read()).json()).data.lessons.find(
    ({ id }) => id === expectedLesson.id
  );
  expect(savedPlan.attendance).toEqual({
    [student.id]: "出席",
    [secondStudent.id]: null,
  });
  expect(Object.keys(savedPlan.attendance)).toEqual([
    student.id,
    secondStudent.id,
  ]);

  signedIn = { user: { email: alternateViewer } };
  const substituteView = await (await read()).json();
  const request = {
    revision: substituteView.revision,
    lessonId: substitutedLesson.id,
    attendance: { [outsideStudent.id]: "老師請假" },
  };
  const invalid = await recordAttendance(request);
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toEqual({
    error: "未能儲存，請檢查課堂及點名紀錄。",
  });
  const substitutedAttendance = { [outsideStudent.id]: "學生請假" };
  const response = await recordAttendance({
    ...request,
    email: editor,
    teacherId: edit.value.id,
    notes: "Overwrite notes",
    start: "06:00",
    actual_teacher: edit.value.id,
    scheduled_teacher: attendanceTeacher.id,
    cancelled: true,
    attendance: substitutedAttendance,
    change: { kind: "lesson", value: { ...substitutedLesson, end: "06:30" } },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true });

  signedIn = { user: { email: editor } };
  const snapshot = await (await read()).json();
  const recorded = {
    ...expectedLesson,
    attendance: { [student.id]: "出席", [secondStudent.id]: null },
  };
  const substituted = {
    ...substitutedLesson,
    attendance: substitutedAttendance,
  };
  expect(snapshot.revision).toBe(3);
  expect(snapshot.data.lessons).toEqual([
    substituted,
    cancelledLesson,
    recorded,
  ]);
  expect(snapshot.data.historical_hours).toEqual([
    { ...historicalHours, superseded: true },
  ]);
  const delta = await (await read("?revision=1&canEdit=true&delta=1")).json();
  expect(delta.delta).toEqual({
    lessons: [
      { position: 0, value: substituted },
      { position: 2, value: recorded },
    ],
    historical_hours: [
      { position: 0, value: { ...historicalHours, superseded: true } },
    ],
  });
  const audit = await t.run((ctx) => ctx.db.query("cdfAudit").collect());
  expect(
    audit.slice(1).map(({ actor, kind, targets }) => ({ actor, kind, targets }))
  ).toEqual([
    { actor: viewer, kind: "lesson", targets: [recorded.id] },
    { actor: alternateViewer, kind: "lesson", targets: [substituted.id] },
  ]);
});

test("teacher attendance enforces current assignments, exact rosters, and a same-origin session", async () => {
  const t = await setupAttendance(false);
  expect((await recordAttendance()).status).toBe(401);
  signedIn = { user: { email: alternateViewer } };
  expect((await recordAttendance({ email: viewer })).status).toBe(403);
  signedIn = { user: { email: "unlisted@example.org" } };
  expect((await recordAttendance({ email: viewer })).status).toBe(403);
  signedIn = { user: { email: viewer } };
  expect((await recordAttendance({}, "https://other.example.org")).status).toBe(
    403
  );
  expect((await recordAttendance({ revision: 1 })).status).toBe(400);
  expect(
    (await recordAttendance({ date: "2026-02-30", lessonId: "2026-02-30:C1" }))
      .status
  ).toBe(400);
  expect((await recordAttendance({ date: otherDate })).status).toBe(400);
  expect((await recordAttendance({ attendance: ["出席", null] })).status).toBe(
    400
  );
  expect(
    (
      await recordAttendance({
        attendance: { [student.id]: "invalid", [secondStudent.id]: null },
      })
    ).status
  ).toBe(400);
  const denied = [
    {
      lessonId: substitutedLesson.id,
      email: alternateViewer,
      attendance: substitutedLesson.attendance,
    },
    { lessonId: cancelledLesson.id, attendance: cancelledLesson.attendance },
    { lessonId: `${lessonDate}:C999` },
    { lessonId: `${lessonDate}:C4`, attendance: {} },
    { attendance: { [student.id]: "出席" } },
    { attendance: { [student.id]: "出席", [outsideStudent.id]: null } },
    {
      attendance: {
        [student.id]: "出席",
        [secondStudent.id]: null,
        [outsideStudent.id]: null,
      },
    },
    {
      attendance: {
        [student.id]: "出席",
        [secondStudent.id]: null,
        ["__proto__"]: null,
      },
    },
  ];
  for (const input of denied) {
    const response = await recordAttendance(input);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "沒有權限存取此課務紀錄。",
    });
  }
  expect(
    (await save({ change: { kind: "lesson", value: substitutedLesson } }))
      .status
  ).toBe(403);
  const userId = await t.run((ctx) =>
    ctx.db.insert("users", {
      email: viewer,
      normalizedEmail: viewer,
      name: "Viewer",
      createdAt: 1,
      lastSeenAt: 1,
    })
  );
  expect(
    (
      await save({
        operation: "updateAccountAccess",
        userId,
        access: { kind: "unlinked" },
      })
    ).status
  ).toBe(403);
  expect((await (await read()).json()).revision).toBe("viewer:T001:1");

  signedIn = { user: { email: editor } };
  expect(
    (
      await save({
        operation: "updateAccountAccess",
        userId,
        access: { kind: "unlinked" },
      })
    ).status
  ).toBe(200);
  signedIn = { user: { email: viewer } };
  expect((await recordAttendance()).status).toBe(403);
  signedIn = { user: { email: editor } };
  expect(
    (
      await save({
        operation: "updateAccountAccess",
        access: { kind: "teacher", teacherId: attendanceTeacher.id },
        userId,
        revision: 2,
      })
    ).status
  ).toBe(200);
  signedIn = { user: { email: viewer } };
  expect((await recordAttendance()).status).toBe(409);
  const reassigned = await (await read()).json();
  expect(reassigned.revision).toBe("viewer:T002:3");
  expect(
    (await recordAttendance({ revision: reassigned.revision })).status
  ).toBe(403);
  const crewId = (await t.query(internal.crewEmails.list, {})).find(
    (row) => row.email === viewer
  )._id;
  await t.mutation(internal.crewEmails.remove, { id: crewId });
  expect(
    (
      await recordAttendance({
        revision: reassigned.revision,
        lessonId: substitutedLesson.id,
        attendance: substitutedLesson.attendance,
      })
    ).status
  ).toBe(403);
});

test("viewer reads scope every bucket and dated substitutions to the signed-in teacher", async () => {
  const original = edit.value;
  const substitute = { id: "T002", name: "Substitute", active: true };
  const other = { id: "T003", name: "Unrelated teacher", active: true };
  const originalStudent = { ...student, id: "S002", name: "Original roster" };
  const substituteStudent = {
    ...student,
    id: "S003",
    name: "Substitute roster",
  };
  const otherStudent = { ...student, id: "S004", name: "Unrelated roster" };
  const originalSlot = slot("C1", "09:00", "10:00", [
    student.id,
    originalStudent.id,
  ]);
  const substituteSlot = {
    ...slot("C2", "10:00", "11:00", [substituteStudent.id]),
    teacher: substitute.id,
  };
  const otherSlot = {
    ...slot("C3", "11:00", "12:00", [otherStudent.id]),
    teacher: other.id,
  };
  const substituted = {
    ...lesson("C1", lessonDate, "09:00", "10:00", { [student.id]: "出席" }),
    actual_teacher: substitute.id,
    notes: `Transfer from ${other.name} with ${otherStudent.name}`,
  };
  const originalHours = { teacher_id: original.id, date: otherDate, hours: 1 };
  const substituteHours = {
    teacher_id: substitute.id,
    date: otherDate,
    hours: 2,
  };
  const historical = {
    date: "2026-12-01",
    attendance: {
      [student.id]: "老師請假",
      [originalStudent.id]: "老師請假",
      [substituteStudent.id]: "出席",
      [otherStudent.id]: "缺席",
    },
    absent_teachers: {
      [student.id]: other.id,
      [originalStudent.id]: original.id,
    },
  };
  const fullData = {
    teachers: [original, substitute, other],
    students: [
      {
        ...student,
        original_schedule: { Tuesday: `${other.name} ${otherSlot.class_id}` },
      },
      originalStudent,
      substituteStudent,
      otherStudent,
    ],
    timetable: [originalSlot, substituteSlot, otherSlot],
    lessons: [substituted],
    historical_hours: [
      originalHours,
      substituteHours,
      { ...substituteHours, teacher_id: other.id },
    ],
    historical_attendance: [historical],
  };
  const t = await setup(fullData);
  await t.run(async (ctx) => {
    await ctx.db.insert("cdfTeacherAssignments", {
      teacherId: original.id,
      normalizedEmail: viewer,
    });
    await ctx.db.insert("cdfTeacherAssignments", {
      teacherId: substitute.id,
      normalizedEmail: alternateViewer,
    });
  });

  signedIn = { user: { email: ` ${viewer.toUpperCase()} ` } };
  const originalResponse = await read(
    `?email=${editor}&teacherId=${other.id}&revision=1&canEdit=false&delta=1`
  );
  expect(originalResponse.status).toBe(200);
  const scoped = await originalResponse.json();
  expect(scoped).toEqual({
    revision: "viewer:T001:1",
    canEdit: false,
    data: {
      teachers: [original],
      students: [student, originalStudent],
      timetable: [
        { ...originalSlot, until: "2026-12-07" },
        { ...originalSlot, from: "2026-12-09" },
      ],
      lessons: [],
      historical_hours: [originalHours],
      historical_attendance: [
        {
          date: historical.date,
          attendance: { [originalStudent.id]: "老師請假" },
          absent_teachers: { [originalStudent.id]: original.id },
        },
      ],
    },
  });
  expect(week(scoped.data, "2026-12-07")).toEqual([]);
  expect(
    week(scoped.data, "2026-12-14").map(({ class_id }) => class_id)
  ).toEqual(["C1"]);
  const originalPoll = `?revision=${scoped.revision}&canEdit=false&delta=1`;
  expect((await read(originalPoll)).status).toBe(204);

  signedIn = { user: { email: alternateViewer } };
  const substituteResponse = await read(originalPoll);
  expect(substituteResponse.status).toBe(200);
  const alternate = await substituteResponse.json();
  const { notes, ...taughtLesson } = substituted;
  expect(JSON.stringify(alternate)).not.toContain(notes);
  expect(alternate).toEqual({
    revision: "viewer:T002:1",
    canEdit: false,
    data: {
      teachers: [substitute],
      students: [student, substituteStudent],
      timetable: [substituteSlot],
      lessons: [
        {
          ...taughtLesson,
          scheduled_teacher: substitute.id,
          isSubstitute: true,
        },
      ],
      historical_hours: [substituteHours],
      historical_attendance: [],
    },
  });
  expect(totals(alternate.data, "2026-12")).toEqual([
    { teacher_id: substitute.id, date: lessonDate, hours: 1, source: "lesson" },
    { ...substituteHours, source: "historical" },
  ]);

  signedIn = { user: { email: editor } };
  expect(await (await read()).json()).toEqual({
    data: fullData,
    revision: 1,
    canEdit: true,
  });
  expect(
    (
      await save({
        change: {
          kind: "student",
          value: { ...otherStudent, name: "Unrelated update" },
        },
      })
    ).status
  ).toBe(200);
  signedIn = { user: { email: alternateViewer } };
  const updated = await read(
    `?revision=${alternate.revision}&canEdit=false&delta=1`
  );
  expect(await updated.json()).toEqual({
    ...alternate,
    revision: "viewer:T002:2",
  });

  await t.run(async (ctx) => {
    const assignment = await ctx.db
      .query("cdfTeacherAssignments")
      .withIndex("by_normalizedEmail", (q) =>
        q.eq("normalizedEmail", alternateViewer)
      )
      .unique();
    await ctx.db.delete("cdfTeacherAssignments", assignment._id);
    const state = await ctx.db.query("cdfState").unique();
    await ctx.db.patch("cdfState", state._id, { revision: 3 });
  });
  expect(
    await (await read("?revision=viewer:T002:2&canEdit=false&delta=1")).json()
  ).toEqual({ data, revision: "viewer::3", canEdit: false });
});

test("scoped lesson and transfer saves fit a tight read limit and preserve stored positions", async () => {
  const t = await setup(
    { ...data, teachers: [edit.value], students: [student] },
    { bytesRead: 4096 }
  );
  const original = lesson("C1", lessonDate, "09:00", "10:00", {
    [student.id]: "出席",
  });
  const other = lesson("C1", otherDate, "09:00", "10:00", {
    [student.id]: "出席",
  });
  const historical = { teacher_id: edit.value.id, date: lessonDate, hours: 1 };
  const large = "x".repeat(5000);
  await t.run(async (ctx) => {
    await ctx.db.insert("cdfLessons", {
      position: 0,
      value: { ...other, notes: large },
    });
    await ctx.db.insert("cdfLessons", { position: 1, value: original });
    await ctx.db.insert("cdfTimetable", {
      position: 0,
      value: slot("C2", "10:00", "11:00", []),
    });
    await ctx.db.insert("cdfTimetable", {
      position: 1,
      value: {
        ...slot("C4", "09:00", "10:00", []),
        day: "Wed",
        subject: large,
      },
    });
    await ctx.db.insert("cdfHistoricalHours", {
      position: 0,
      value: { ...historical, date: otherDate },
    });
    await ctx.db.insert("cdfHistoricalHours", {
      position: 1,
      value: historical,
    });
    await ctx.db.insert("cdfHistoricalAttendance", {
      position: 0,
      value: { date: otherDate, attendance: { [student.id]: large } },
    });
  });
  signedIn = { user: { email: editor } };

  const clash = await save({
    change: {
      kind: "lesson",
      value: { ...original, start: "10:00", end: "11:00" },
    },
  });
  expect(clash.status).toBe(400);
  expect((await clash.json()).error).toContain("C2");
  const cancellation = { ...original, cancelled: true };
  expect(
    (await save({ change: { kind: "lesson", value: cancellation } })).status
  ).toBe(200);
  expect((await save()).status).toBe(409);

  const newLesson = lesson("C3", lessonDate, "11:00", "12:00", {
    [student.id]: null,
  });
  expect(
    (await save({ revision: 2, change: { kind: "lesson", value: newLesson } }))
      .status
  ).toBe(200);
  const source = { ...newLesson, attendance: {} };
  const destination = lesson("C2", lessonDate, "10:00", "11:00", {
    [student.id]: null,
  });
  const wrongDay = lesson("C2", otherDate, "10:00", "11:00", {
    [student.id]: null,
  });
  expect(
    (
      await save({
        revision: 3,
        change: { kind: "transfer", value: source, destination: wrongDay },
      })
    ).status
  ).toBe(400);
  expect(
    (
      await save({
        revision: 3,
        change: { kind: "transfer", value: source, destination },
      })
    ).status
  ).toBe(200);

  const response = await read("?revision=1&canEdit=true&delta=1");
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    revision: 4,
    canEdit: true,
    delta: {
      lessons: [
        { position: 1, value: cancellation },
        { position: 2, value: source },
        { position: 3, value: destination },
      ],
      historical_hours: [
        { position: 1, value: { ...historical, superseded: true } },
      ],
    },
  });
});

test("person edits use the person ID index and stale saves stop before reading the target", async () => {
  const t = await setup(
    { ...data, teachers: [edit.value], students: [student] },
    { bytesRead: 4096 }
  );
  const other = { id: "T002", name: "x".repeat(5000), active: true };
  await t.run((ctx) =>
    ctx.db.insert("cdfTeachers", { position: 1, value: other })
  );
  signedIn = { user: { email: editor } };

  const teacher = { ...edit.value, name: "Updated" };
  const updatedStudent = { ...student, grade: "P2" };
  expect(
    (await save({ change: { kind: "teacher", value: teacher } })).status
  ).toBe(200);
  expect(
    (await save({ change: { kind: "teacher", value: other } })).status
  ).toBe(409);
  expect(
    (
      await save({
        revision: 2,
        change: { kind: "student", value: updatedStudent },
      })
    ).status
  ).toBe(200);
  expect(await (await read("?revision=1&canEdit=true&delta=1")).json()).toEqual(
    {
      revision: 3,
      canEdit: true,
      delta: {
        students: [{ position: 0, value: updatedStudent }],
        teachers: [{ position: 0, value: teacher }],
      },
    }
  );
});

test("slot splits retain their positions and validate dated snapshot clashes without imported history", async () => {
  const original = slot("C1", "09:00", "10:00", [student.id]);
  const saved = lesson("C2", lessonDate, "10:00", "11:00", {});
  const t = await setup(
    {
      ...data,
      teachers: [edit.value],
      students: [student],
      timetable: [original],
      lessons: [saved],
    },
    { bytesRead: 4096 }
  );
  await t.run(async (ctx) => {
    await ctx.db.insert("cdfLessons", {
      position: 1,
      value: {
        ...lesson("C2", "2026-12-01", "10:00", "11:00", {}),
        notes: "x".repeat(5000),
      },
    });
    await ctx.db.insert("cdfHistoricalAttendance", {
      position: 0,
      value: {
        date: otherDate,
        attendance: { [student.id]: "x".repeat(5000) },
      },
    });
  });
  signedIn = { user: { email: editor } };

  const newVersion = {
    ...original,
    from: lessonDate,
    start: "10:00",
    end: "11:00",
  };
  const change = {
    kind: "slot",
    originalFrom: original.from,
    value: newVersion,
  };
  const clash = await save({ change });
  expect(clash.status).toBe(400);
  expect((await clash.json()).error).toContain("C2");
  const allowed = { ...newVersion, start: "11:00", end: "12:00" };
  expect((await save({ change: { ...change, value: allowed } })).status).toBe(
    200
  );
  expect(await (await read("?revision=1&canEdit=true&delta=1")).json()).toEqual(
    {
      revision: 2,
      canEdit: true,
      delta: {
        timetable: [
          { position: 0, value: { ...original, until: "2026-12-07" } },
          { position: 1, value: allowed },
        ],
      },
    }
  );
});
