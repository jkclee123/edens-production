import { targetConfig } from "./cloudflare";
import { Database } from "bun:sqlite";
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { totals, validate } from "../lib/cdf/engine.js";
import type { Data } from "../lib/cdf/types";

const buckets = {
  students: "cdfStudents",
  teachers: "cdfTeachers",
  timetable: "cdfTimetable",
  lessons: "cdfLessons",
  historical_hours: "cdfHistoricalHours",
  historical_attendance: "cdfHistoricalAttendance",
};
export const tables = [
  "crewEmails",
  "users",
  "locations",
  "inventory",
  "locationOrders",
  "notices",
  "dailyVerse",
  "todos",
  ...Object.values(buckets),
  "cdfState",
  "cdfAudit",
  "cdfTeacherAssignments",
  "cdfPushSubscriptions",
];

type Row = Record<string, unknown>;
function documents(directory: string, table: string): Row[] {
  const file = join(directory, table, "documents.jsonl");
  if (!existsSync(file))
    throw new Error(
      `Missing ${table}/documents.jsonl. Supply a complete export, including empty tables.`
    );
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim())
    .map((line, index) => {
      try {
        return JSON.parse(line);
      } catch {
        throw new Error(`Invalid JSON in ${table} row ${index + 1}`);
      }
    });
}
function sqlValue(value: unknown) {
  if (value == null) return "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (text.includes("\0")) throw new Error("Unsupported NUL in snapshot");
  return "'" + text.replaceAll("'", "''") + "'";
}

function checkRelations(db: Database) {
  for (const [table, field, other] of [
    ["inventory", "locationId", "locations"],
    ["inventory", "updatedByUserId", "users"],
    ["locationOrders", "locationId", "locations"],
    ["locationOrders", "userId", "users"],
    ["todos", "createdByUserId", "users"],
    ["todos", "assigneeId", "users"],
    ["todos", "parentId", "todos"],
    ["notices", "createdByUserId", "users"],
  ]) {
    if (
      db
        .query(
          `SELECT 1 FROM ${table} t LEFT JOIN ${other} u ON u._id=t.${field}
      WHERE t.${field} IS NOT NULL AND u._id IS NULL LIMIT 1`
        )
        .get()
    )
      throw new Error(`Broken reference in ${table}.${field}`);
  }
  if (
    db
      .query(
        `SELECT 1 FROM cdfTeacherAssignments a LEFT JOIN cdfTeachers t ON json_extract(t.value,'$.id')=a.teacherId
    LEFT JOIN crewEmails c ON c.normalizedEmail=a.normalizedEmail WHERE t._id IS NULL OR c._id IS NULL OR c.cdfEditor=1 LIMIT 1`
      )
      .get()
  )
    throw new Error("Invalid CDF assignment");
  const data = Object.fromEntries(
    Object.entries(buckets).map(([key, table]) => {
      const rows = db
        .query<{ position: number; value: string }, []>(
          `SELECT position,value FROM ${table} ORDER BY position`
        )
        .all();
      return [
        key,
        rows.map((row, index) => {
          if (index !== row.position)
            throw new Error(`Invalid ${table} position`);
          return JSON.parse(row.value);
        }),
      ];
    })
  ) as Data;
  if (validate(data).length) throw new Error("CDF records failed validation");
  if (
    Object.values(data).some((rows) => rows.length) &&
    !db.query("SELECT 1 FROM cdfState").get()
  )
    throw new Error("Missing CDF state");
  const months = new Set(
    [...data.lessons, ...data.historical_hours].map((row) =>
      row.date.slice(0, 7)
    )
  );
  return Object.fromEntries(
    [...months]
      .sort()
      .map((month) => [
        month,
        totals(data, month).reduce((n, row) => n + row.hours, 0),
      ])
  );
}

function photoFiles(directory: string, db: Database) {
  const folder = join(directory, "_storage");
  const keys = db
    .query<{ photoId: string }, []>(
      "SELECT DISTINCT photoId FROM todos WHERE photoId IS NOT NULL"
    )
    .all();
  if (!keys.length) return [];
  const files = readdirSync(folder);
  const metadata = documents(directory, "_storage");
  return keys.map(({ photoId }) => {
    if (!/^[\w-]+$/.test(photoId)) throw new Error("Invalid photo key");
    const file = files.find(
      (name) => name === photoId || name.startsWith(photoId + ".")
    );
    const record = metadata.find((row) => row._id === photoId);
    if (!file || !record)
      throw new Error("Missing linked todo photo or metadata");
    const path = join(folder, file);
    const checksum = createHash("sha256").update(readFileSync(path)).digest();
    if (
      statSync(path).size !== record.size ||
      (record.sha256 &&
        record.sha256 !== checksum.toString("base64") &&
        record.sha256 !== checksum.toString("hex"))
    )
      throw new Error("Todo photo size or checksum mismatch");
    const type =
      typeof record.contentType === "string" &&
      /^image\/[\w.+-]+$/.test(record.contentType)
        ? record.contentType
        : "application/octet-stream";
    return { key: photoId, path, type, hash: checksum.toString("hex") };
  });
}

export function prepareSnapshot(directory: string, reusePush = false) {
  const db = new Database(":memory:");
  try {
    for (const name of readdirSync("migrations")
      .sort()
      .filter((file) => file.endsWith(".sql")))
      db.exec(readFileSync(join("migrations", name), "utf8"));
    const queries: string[] = [];
    const counts: Record<string, number> = {};
    for (const table of tables) {
      const target =
        table === "cdfPushSubscriptions" ? "push_subscriptions" : table;
      const columns = new Set(
        db
          .query<{ name: string }, []>(`PRAGMA table_info("${target}")`)
          .all()
          .map((c) => c.name)
      );
      const source = documents(directory, table);
      counts[target] = source.length;
      for (let row of source) {
        if (table === "cdfPushSubscriptions") {
          const keys = row.keys as { auth: string; p256dh: string };
          row = {
            id: row._id,
            email: row.email,
            endpoint: row.endpoint,
            auth_key: keys.auth,
            p256dh: keys.p256dh,
            cdf_enabled: reusePush,
            last_cdf_reminder_date: row.lastReminderDate,
          };
        }
        const names = Object.keys(row);
        if (names.some((key) => !columns.has(key)))
          throw new Error(`Unknown column in ${table}`);
        const sql = `INSERT INTO "${target}" (${names.map((k) => '"' + k + '"').join(",")}) VALUES (${names.map((k) => sqlValue(row[k])).join(",")});`;
        db.exec(sql);
        queries.push(sql);
      }
    }
    const monthlyHours = checkRelations(db);
    const photos = photoFiles(directory, db);
    return { sql: queries.join("\n"), photos, counts, monthlyHours };
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const [source, mode = "--check", ...options] = Bun.argv.slice(2);
  if (
    !source ||
    !["--check", "--local", "--remote"].includes(mode) ||
    options.some((s) => s !== "--same-origin-and-vapid")
  ) {
    throw new Error(
      "Usage: bun run import:snapshot <unpacked-export> [--check|--local|--remote] [--same-origin-and-vapid]"
    );
  }
  const prepared = prepareSnapshot(
    resolve(source),
    options.includes("--same-origin-and-vapid")
  );
  console.log({
    counts: prepared.counts,
    photos: prepared.photos.length,
    monthlyHours: prepared.monthlyHours,
  });
  if (mode !== "--check") {
    const remote = mode === "--remote" ? targetConfig() : undefined;
    const run = (args: string[]) =>
      execFileSync(
        "node_modules/.bin/wrangler",
        [...args, mode, ...(remote ? ["--config", remote.file] : [])],
        {
          encoding: "utf8",
          env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
        }
      );
    const counts = () => {
      const names = Object.keys(prepared.counts);
      const sql =
        "SELECT " +
        names.map((t) => `(SELECT COUNT(*) FROM "${t}") AS "${t}"`).join(", ");
      const result = JSON.parse(
        run(["d1", "execute", "DB", "--json", "--command", sql])
      );
      const row = result[0].results[0];
      return names.map((name) => {
        if (!Number.isSafeInteger(row[name]))
          throw new Error("Missing count for " + name);
        return { name, n: row[name] as number };
      });
    };
    if (counts().some((r) => r.n !== 0))
      throw new Error(
        "Import requires an empty target. No records were changed."
      );
    const temp = mkdtempSync(join(tmpdir(), "edens-import-"));
    try {
      const file = join(temp, "snapshot.sql");
      writeFileSync(file, prepared.sql, { mode: 0o600 });
      const config = Bun.JSONC.parse(
        readFileSync("wrangler.jsonc", "utf8")
      ) as { r2_buckets: { binding: string; bucket_name: string }[] };
      const bucket =
        remote?.bucket ??
        config.r2_buckets.find((b) => b.binding === "PHOTOS")!.bucket_name;
      for (const { key, path, type, hash } of prepared.photos) {
        const object = bucket + "/" + key;
        run([
          "r2",
          "object",
          "put",
          object,
          "--file",
          path,
          "--content-type",
          type,
        ]);
        const copy = join(temp, "verify");
        run(["r2", "object", "get", object, "--file", copy]);
        if (
          createHash("sha256").update(readFileSync(copy)).digest("hex") !== hash
        )
          throw new Error("R2 verification failed");
        rmSync(copy);
      }
      if (prepared.sql) run(["d1", "execute", "DB", "--file", file, "--yes"]);
      for (const { name, n } of counts())
        if (prepared.counts[name] !== n)
          throw new Error("Count mismatch: " + name);
      console.log("Verified D1 record counts and linked R2 objects.");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
}
