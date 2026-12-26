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
