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

async function setup(seed = data, transactionLimits) {
  const t = convexTest({
    schema,
    modules: {
      "./_generated/api.js": () => import("../convex/_generated/api"),
      "./cdf.ts": () => import("../convex/cdf"),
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
  for (const email of [editor, viewer])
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
  const poll = () =>
    GET(new Request(origin + "/api/cdf?revision=1&canEdit=false"));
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
  expect(await (await read(query)).json()).toEqual({ ...full, canEdit: false });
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
