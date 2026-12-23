import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const fixture = {
  students: [
    { id: "S002", name: "Demo Student Two", grade: "F.2", active: true, original_schedule: { Tue: "Math" } },
    { id: "S001", name: "Demo Student One", grade: "F.1", active: false, original_schedule: {} },
  ],
  teachers: [{ id: "T001", name: "Demo Teacher", active: true }],
  timetable: [],
  lessons: [],
  historical_hours: [],
  historical_attendance: [],
};

async function writeFixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "cdf-migration-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await Promise.all(Object.entries(fixture).map(([bucket, rows]) =>
    writeFile(join(directory, `${bucket}.jsonl`), rows.map((row) => JSON.stringify(row)).join("\n")),
  ));
  return directory;
}

function run(directory, mode, env = {}) {
  const path = fileURLToPath(new URL("./migrate-cdf.mjs", import.meta.url));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path, directory, mode], { env: { ...process.env, ...env } });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

test("source check reports counts and suppresses malformed content", async (t) => {
  const directory = await writeFixture(t);
  const checked = await run(directory, "--check-source");
  assert.equal(checked.code, 0);
  assert.equal(JSON.parse(checked.stdout).records.students, 2);
  assert.doesNotMatch(checked.stdout, /Demo Student/);
  assert.equal(checked.stderr, "");

  await writeFile(join(directory, "lessons.jsonl"), "\n{fixture-content");
  const invalid = await run(directory, "--check-source");
  assert.equal(invalid.code, 1);
  assert.match(invalid.stderr, /lessons\.jsonl at line 2/);
  assert.doesNotMatch(invalid.stderr, /fixture-content/);
});

test("admin import and reconciliation preserve every field and roster order", async (t) => {
  const directory = await writeFixture(t);
  let data;
  const calls = [];
  const server = createServer(async (request, response) => {
    let contents = "";
    for await (const chunk of request) contents += chunk;
    const { path, args } = JSON.parse(contents);
    calls.push({ path, authorization: request.headers.authorization });

    let value;
    if (path === "cdfMigration:seed") {
      const imported = data === undefined;
      data = args.data;
      value = { imported, revision: 1 };
    } else {
      value = { data, revision: 1 };
    }

    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ status: "success", value }));
  });
  t.after(() => server.close());
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const env = {
    CDF_CONVEX_URL: `http://127.0.0.1:${server.address().port}`,
    CDF_CONVEX_ADMIN_KEY: "demo-api-token",
  };

  const applied = await run(directory, "--apply", env);
  assert.equal(applied.code, 0, applied.stderr);
  assert.deepEqual(data, fixture);
  assert.equal(JSON.parse(applied.stdout).reconciled, true);
  assert.equal(JSON.parse(applied.stdout).imported, true);
  assert.doesNotMatch(applied.stdout, /Demo Student|demo-api-token/);
  assert.equal(applied.stderr, "");

  const reconciled = await run(directory, "--reconcile", env);
  assert.equal(reconciled.code, 0, reconciled.stderr);
  assert.equal(JSON.parse(reconciled.stdout).reconciled, true);
  assert.deepEqual(calls.map(({ path }) => path), [
    "cdfMigration:seed",
    "cdfMigration:snapshot",
    "cdfMigration:snapshot",
  ]);
  assert.ok(calls.every(({ authorization }) => authorization === "Convex demo-api-token"));

  data.students.reverse();
  const mismatch = await run(directory, "--reconcile", env);
  assert.equal(mismatch.code, 1);
  assert.match(mismatch.stderr, /Reconciliation failed for students/);
  assert.doesNotMatch(mismatch.stderr, /Demo Student/);
});
