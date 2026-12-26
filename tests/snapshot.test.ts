import { expect, test } from "bun:test";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Database } from "bun:sqlite";
import { prepareSnapshot, tables } from "../scripts/import-snapshot";

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "edens-test-"));
  const row = { _id: "one", _creationTime: 1 };
  const profile = {
    ...row,
    email: "crew@example.org",
    normalizedEmail: "crew@example.org",
    createdAt: 1,
  };
  function write(table: string, ...rows: object[]) {
    mkdirSync(join(directory, table), { recursive: true });
    writeFileSync(
      join(directory, table, "documents.jsonl"),
      rows.map((r) => JSON.stringify(r)).join("\n")
    );
  }
  for (const table of tables) write(table);
  write("users", { ...profile, name: "Sam's team", lastSeenAt: 1 });
  write("crewEmails", { ...profile, cdfEditor: false });
  write("todos", {
    ...row,
    name: "Task",
    status: "REVIEW",
    photoId: "photo",
    createdAt: 1,
    updatedAt: 2,
    isActive: true,
    createdByUserId: "one",
    createdByEmail: profile.email,
  });
  write("_storage", {
    ...row,
    _id: "photo",
    size: 3,
    contentType: "image/jpeg",
  });
  writeFileSync(join(directory, "_storage", "photo"), "abc");
  write("cdfState", { ...row, revision: 5 });
  write("cdfTeachers", {
    ...row,
    position: 0,
    value: { id: "T1", name: "Teacher", active: true },
  });
  write("cdfTeacherAssignments", {
    ...row,
    teacherId: "T1",
    normalizedEmail: profile.email,
  });
  write("cdfAudit", {
    ...row,
    revision: 5,
    kind: "import",
    actor: "owner",
    targets: ["T1"],
    at: 5,
    date: "2026-12-24",
  });
  write("cdfPushSubscriptions", {
    ...row,
    email: profile.email,
    endpoint: "https://example.org/sub",
    keys: { p256dh: "key", auth: "auth" },
    lastReminderDate: "2026-12-24",
  });
  return { directory, write };
}

test("a full snapshot restores IDs, text, permissions, JSON, files and disabled-by-default push", () => {
  const { directory } = fixture();
  const db = new Database(":memory:");
  try {
    const prepared = prepareSnapshot(directory);
    expect(prepared.photos.map((p) => p.key)).toEqual(["photo"]);
    for (const file of readdirSync("migrations").sort())
      db.exec(readFileSync(join("migrations", file), "utf8"));
    db.exec(prepared.sql);
    expect(db.query("SELECT name FROM users").get()).toEqual({
      name: "Sam's team",
    });
    expect(db.query("SELECT * FROM todos").get()).toMatchObject({
      createdByUserId: "one",
      photoId: "photo",
      isActive: 1,
    });
    expect(db.query("SELECT targets FROM cdfAudit").get()).toEqual({
      targets: '["T1"]',
    });
    expect(
      db.query("SELECT cdf_enabled,todo_enabled FROM push_subscriptions").get()
    ).toEqual({ cdf_enabled: 0, todo_enabled: 0 });
    expect(() => db.exec(prepared.sql)).toThrow();
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
test("missing attachments and invalid account references block the import", () => {
  const { directory, write } = fixture();
  try {
    rmSync(join(directory, "_storage", "photo"));
    expect(() => prepareSnapshot(directory)).toThrow("Missing linked");
    write("users");
    expect(() => prepareSnapshot(directory)).toThrow("Broken reference");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
