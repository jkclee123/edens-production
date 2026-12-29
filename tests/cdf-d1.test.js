import { expect, test } from "bun:test";
import { countIncomplete, handleCdf } from "../server/cdf";
import { openCdf } from "./cdf-d1-fixture";

const owner = "jkclee123@gmail.com";
const teacher = { id: "T1", name: "Teacher", active: true };
const student = { id: "S1", name: "Student", grade: "P1", active: true };

function save(db, email = owner) {
  return handleCdf(
    new Request("https://example.org/api/cdf", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        revision: 1,
        change: { kind: "teacher", value: teacher },
      }),
    }),
    db,
    email
  );
}

test("a failed CDF row write rolls back the audit entry and revision", async () => {
  const t = openCdf({ crew: [owner], seed: {} });
  try {
    t.sqlite.exec(`
      CREATE TRIGGER rejectTeacher BEFORE INSERT ON cdfTeachers
      BEGIN SELECT RAISE(ABORT, 'private database error'); END;
    `);
    const response = await save(t.db);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("private database error");
    expect(t.sqlite.query("SELECT revision FROM cdfState").get().revision).toBe(
      1
    );
    expect(t.audit().map(({ revision }) => revision)).toEqual([1]);

    t.sqlite.exec("DROP TRIGGER rejectTeacher");
    expect((await save(t.db)).status).toBe(200);
    expect(t.audit().map(({ revision }) => revision)).toEqual([1, 2]);
  } finally {
    t.sqlite.close();
  }
});

test("crew revocation between CDF validation and commit prevents a write", async () => {
  const email = "editor@example.org";
  const t = openCdf({ crew: [owner, email], seed: {} });
  try {
    t.sqlite
      .query("UPDATE crewEmails SET cdfEditor = 1 WHERE normalizedEmail = ?")
      .run(email);
    const db = {
      ...t.db,
      async batch(statements) {
        if (statements[0].sql.includes("INSERT INTO cdfAudit"))
          t.removeCrew(email);
        return t.db.batch(statements);
      },
    };
    expect((await save(db, email)).status).toBe(403);
    expect(
      t.sqlite.query("SELECT COUNT(*) AS count FROM cdfTeachers").get().count
    ).toBe(0);
    expect(t.audit().map(({ revision }) => revision)).toEqual([1]);
  } finally {
    t.sqlite.close();
  }
});

test("reminders count only incomplete active lessons on the requested date", async () => {
  const date = "2026-12-08";
  const slot = {
    class_id: "planned",
    day: "Tue",
    start: "09:00",
    end: "10:00",
    subject: "Math",
    teacher: teacher.id,
    students: [student.id],
    from: date,
    until: null,
  };
  function lesson(class_id, mark, cancelled = false) {
    return {
      id: `${date}:${class_id}`,
      date,
      class_id,
      subject: "Math",
      start: "11:00",
      end: "12:00",
      scheduled_teacher: teacher.id,
      attendance: { [student.id]: mark },
      cancelled,
    };
  }
  const t = openCdf({
    seed: {
      teachers: [teacher],
      students: [student],
      timetable: [slot],
      lessons: [
        lesson("incomplete", null),
        lesson("cancelled", null, true),
        lesson("done", "出席"),
        {
          ...lesson("closure", "天氣"),
          attendance: { [student.id]: "天氣", S2: null },
        },
        {
          ...lesson("absence", "老師請假"),
          attendance: { [student.id]: "老師請假", S2: null },
        },
      ],
    },
  });
  try {
    expect(await countIncomplete(t.db, date)).toBe(2);
    expect(await countIncomplete(t.db, "2026-12-09")).toBe(0);
  } finally {
    t.sqlite.close();
  }
});

const attendanceDate = "2026-12-08";
const assignedEmail = "teacher@example.org";
const substitute = { id: "T2", name: "Substitute", active: true };
const classmate = { ...student, id: "S2", name: "Classmate" };
const plannedId = `${attendanceDate}:planned`;
const savedId = `${attendanceDate}:saved`;
const foreignId = `${attendanceDate}:foreign`;
const savedLesson = {
  id: savedId,
  date: attendanceDate,
  class_id: "saved",
  subject: "English",
  start: "10:00",
  end: "11:00",
  scheduled_teacher: substitute.id,
  actual_teacher: teacher.id,
  attendance: { [student.id]: null, [classmate.id]: "學生請假" },
  notes: "Private notes",
  cancelled: false,
};
const foreignLesson = {
  ...savedLesson,
  id: foreignId,
  class_id: "foreign",
  start: "11:00",
  end: "12:00",
  actual_teacher: substitute.id,
};

function studentAttendanceDb(seed = {}) {
  const t = openCdf({
    crew: [owner, assignedEmail],
    seed: {
      teachers: [teacher, substitute],
      students: [student, classmate],
      timetable: [
        {
          class_id: "planned",
          day: "Tue",
          start: "09:00",
          end: "10:00",
          subject: "Math",
          teacher: teacher.id,
          students: [student.id, classmate.id],
          from: attendanceDate,
          until: null,
        },
      ],
      lessons: [savedLesson, foreignLesson],
      ...seed,
    },
  });
  t.insert("cdfTeacherAssignments", {
    normalizedEmail: assignedEmail,
    teacherId: teacher.id,
  });
  return t;
}

function studentAttendance(db, email, revision, marks, overrides = {}) {
  return handleCdf(
    new Request("https://example.org/api/cdf", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operation: "recordStudentAttendance",
        revision,
        date: attendanceDate,
        studentId: student.id,
        marks,
        ...overrides,
      }),
    }),
    db,
    email
  );
}

test("single-student attendance saves planned and substitute marks in one scoped revision", async () => {
  const t = studentAttendanceDb();
  try {
    const response = await studentAttendance(
      t.db,
      assignedEmail,
      "viewer:T1:1",
      {
        [plannedId]: "出席",
        [savedId]: "學生請假",
      }
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      revision: "viewer:T1:2",
    });
    expect(t.audit().at(-1)).toMatchObject({
      revision: 2,
      actor: assignedEmail,
      kind: "recordStudentAttendance",
      targets: [plannedId, savedId],
    });
    const delta = await handleCdf(
      new Request(
        "https://example.org/api/cdf?revision=1&canEdit=true&delta=1"
      ),
      t.db,
      owner
    );
    expect(await delta.json()).toMatchObject({
      revision: 2,
      canEdit: true,
      delta: {
        lessons: [
          {
            position: 0,
            value: {
              ...savedLesson,
              attendance: {
                [student.id]: "學生請假",
                [classmate.id]: "學生請假",
              },
            },
          },
          {
            position: 2,
            value: {
              id: plannedId,
              attendance: { [student.id]: "出席", [classmate.id]: null },
            },
          },
        ],
      },
    });
    const edited = await studentAttendance(t.db, owner, 2, {
      [savedId]: null,
      [foreignId]: "缺席",
    });
    expect(await edited.json()).toEqual({ ok: true, revision: 3 });
    expect(t.audit().map(({ revision }) => revision)).toEqual([1, 2, 3]);
    const rows = t.sqlite
      .query("SELECT value, changedRevision FROM cdfLessons ORDER BY position")
      .all();
    expect(rows.map(({ changedRevision }) => changedRevision)).toEqual([
      3, 3, 2,
    ]);
    expect(JSON.parse(rows[0].value)).toEqual(savedLesson);
  } finally {
    t.sqlite.close();
  }
});

test("invalid or unauthorized student attendance batches leave all lessons unchanged", async () => {
  const cancelled = { ...foreignLesson, cancelled: true };
  const t = studentAttendanceDb({ lessons: [savedLesson, cancelled] });
  try {
    const saveMarks = (marks, overrides) =>
      studentAttendance(t.db, assignedEmail, "viewer:T1:1", marks, overrides);
    expect((await saveMarks({})).status).toBe(400);
    expect((await saveMarks({ [plannedId]: "invalid" })).status).toBe(400);
    expect(
      (await saveMarks({ [plannedId]: "缺席", "2026-12-09:planned": null }))
        .status
    ).toBe(400);
    expect(
      (await saveMarks({ [plannedId]: "缺席" }, { date: "2026-02-30" })).status
    ).toBe(400);
    expect(
      (await saveMarks({ [plannedId]: "缺席" }, { studentId: "toString" }))
        .status
    ).toBe(403);
    expect(
      (await saveMarks({ [plannedId]: "缺席", [foreignId]: "出席" })).status
    ).toBe(403);
    expect(
      (await saveMarks({ [plannedId]: "缺席", [savedId]: "老師請假" })).status
    ).toBe(400);
    expect(
      (await saveMarks({ [plannedId]: "缺席" }, { revision: "viewer:T1:0" }))
        .status
    ).toBe(409);
    expect(
      (await studentAttendance(t.db, owner, 1, { [foreignId]: "出席" })).status
    ).toBe(403);
    expect(
      (
        await studentAttendance(t.db, owner, "viewer:T1:1", {
          [plannedId]: "出席",
        })
      ).status
    ).toBe(409);
    expect(
      (
        await studentAttendance(t.db, "outsider@example.org", 1, {
          [plannedId]: "出席",
        })
      ).status
    ).toBe(403);

    t.patch(
      "cdfLessons",
      t.sqlite.query("SELECT _id FROM cdfLessons WHERE position = 1").get()._id,
      {
        value: foreignLesson,
      }
    );
    expect(
      (await saveMarks({ [plannedId]: "缺席", [foreignId]: "出席" })).status
    ).toBe(403);
    t.patch(
      "cdfLessons",
      t.sqlite.query("SELECT _id FROM cdfLessons WHERE position = 0").get()._id,
      {
        value: {
          ...savedLesson,
          attendance: { [student.id]: null, [classmate.id]: "天氣" },
        },
      }
    );
    expect(
      (await saveMarks({ [plannedId]: "缺席", [savedId]: "出席" })).status
    ).toBe(400);
    expect(t.audit().map(({ revision }) => revision)).toEqual([1]);
    expect(
      t.sqlite.query("SELECT COUNT(*) AS count FROM cdfLessons").get().count
    ).toBe(2);
  } finally {
    t.sqlite.close();
  }
});

test("single-student attendance protects displayed historical teacher absences", async () => {
  const historical = {
    date: attendanceDate,
    attendance: { [student.id]: "老師請假" },
    absent_teachers: { [student.id]: teacher.id },
  };
  const t = studentAttendanceDb({ historical_attendance: [historical] });
  try {
    const overwrite = await studentAttendance(t.db, owner, 1, {
      [savedId]: "學生請假",
      [plannedId]: "學生請假",
    });
    expect(overwrite.status).toBe(400);
    expect(
      (
        await studentAttendance(
          t.db,
          assignedEmail,
          "viewer:T1:1",
          {
            [plannedId]: "出席",
          },
          { studentId: classmate.id }
        )
      ).status
    ).toBe(400);
    expect(t.audit().map(({ revision }) => revision)).toEqual([1]);
    const allowed = await studentAttendance(t.db, owner, 1, {
      [savedId]: "學生請假",
    });
    expect(await allowed.json()).toEqual({ ok: true, revision: 2 });
    expect(
      JSON.parse(
        t.sqlite.query("SELECT value FROM cdfHistoricalAttendance").get().value
      )
    ).toEqual(historical);
  } finally {
    t.sqlite.close();
  }
});

test("the student attendance transaction rolls back partial row writes and the audit", async () => {
  const t = studentAttendanceDb();
  try {
    t.sqlite.exec(`
      CREATE TRIGGER rejectPlanned BEFORE INSERT ON cdfLessons
      WHEN json_extract(NEW.value, '$.class_id') = 'planned'
      BEGIN SELECT RAISE(ABORT, 'private database error'); END;
    `);
    const marks = { [savedId]: "出席", [plannedId]: "出席" };
    expect((await studentAttendance(t.db, owner, 1, marks)).status).toBe(502);
    expect(t.audit().map(({ revision }) => revision)).toEqual([1]);
    expect(t.sqlite.query("SELECT revision FROM cdfState").get().revision).toBe(
      1
    );
    const rows = t.sqlite
      .query("SELECT value, changedRevision FROM cdfLessons ORDER BY position")
      .all();
    expect(rows.map(({ value }) => JSON.parse(value))).toEqual([
      savedLesson,
      foreignLesson,
    ]);
    expect(rows.map(({ changedRevision }) => changedRevision)).toEqual([
      null,
      null,
    ]);
  } finally {
    t.sqlite.close();
  }
});
