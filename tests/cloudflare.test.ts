import { expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const script = resolve(import.meta.dir, "../scripts/cloudflare.ts");
const commit = "a".repeat(40);
const lookup =
  "git ls-remote --exit-code https://github.com/jkclee123/edens-production.git refs/heads/main";

function run(mode: string, env: Record<string, string> = {}) {
  const cwd = mkdtempSync(resolve(tmpdir(), "edens-deploy-"));
  try {
    mkdirSync(resolve(cwd, "dist/server"), { recursive: true });
    mkdirSync(resolve(cwd, "node_modules/.bin"), { recursive: true });
    writeFileSync(
      resolve(cwd, "dist/server/wrangler.json"),
      JSON.stringify({
        d1_databases: [{ binding: "DB" }],
        r2_buckets: [{ binding: "PHOTOS" }],
      })
    );
    writeFileSync(resolve(cwd, "commands"), "");
    writeFileSync(
      resolve(cwd, "git"),
      `#!/bin/sh
printf 'git %s\n' "$*" >> commands
printf '%s' "$GIT_RESPONSE"
exit "$GIT_STATUS"
`,
      { mode: 0o755 }
    );
    writeFileSync(
      resolve(cwd, "node_modules/.bin/wrangler"),
      `#!/bin/sh
printf 'wrangler %s\n' "$*" >> commands
`,
      { mode: 0o755 }
    );
    const result = Bun.spawnSync([process.execPath, script, mode], {
      cwd,
      env: {
        PATH: cwd,
        EDENS_TARGET: "production",
        D1_DATABASE_ID: "00000000-0000-0000-0000-000000000000",
        WORKERS_CI: "1",
        WORKERS_CI_BRANCH: "main",
        WORKERS_CI_COMMIT_SHA: commit,
        GIT_RESPONSE: `${commit}\trefs/heads/main\n`,
        GIT_STATUS: "0",
        ...env,
      },
    });
    return {
      exitCode: result.exitCode,
      stdout: result.stdout.toString(),
      stderr: result.stderr.toString(),
      commands: readFileSync(resolve(cwd, "commands"), "utf8")
        .trim()
        .split("\n")
        .filter(Boolean),
    };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const config = "--config dist/server/production.json";
const migrate = `wrangler d1 migrations apply DB --remote ${config}`;
const deploy = `wrangler deploy ${config}`;

test("a current Workers Builds commit migrates and deploys", () => {
  const result = run("--deploy");
  expect(result.exitCode).toBe(0);
  expect(result.commands).toEqual([lookup, migrate, deploy]);
});

test("a superseded Workers Builds commit skips migration and deploy", () => {
  const result = run("--deploy", {
    GIT_RESPONSE: `${"b".repeat(40)}\trefs/heads/main\n`,
  });
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toContain(
    `Skipping superseded production commit ${commit}`
  );
  expect(result.commands).toEqual([lookup]);
});

test.each([
  ["staging target", { EDENS_TARGET: "staging" }, "EDENS_TARGET=production"],
  [
    "non-main branch",
    { WORKERS_CI_BRANCH: "feature" },
    "WORKERS_CI_BRANCH=main",
  ],
  ["missing branch", { WORKERS_CI_BRANCH: "" }, "WORKERS_CI_BRANCH=main"],
  [
    "malformed SHA",
    { WORKERS_CI_COMMIT_SHA: "deadbeef" },
    "valid WORKERS_CI_COMMIT_SHA",
  ],
  ["missing SHA", { WORKERS_CI_COMMIT_SHA: "" }, "valid WORKERS_CI_COMMIT_SHA"],
] as const)(
  "Workers Builds rejects a %s before looking up main",
  (_, env, error) => {
    const result = run("--deploy", env);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(error);
    expect(result.commands).toEqual([]);
  }
);

test.each([
  [
    "a failed lookup",
    { GIT_STATUS: "2" },
    "Could not look up the production main tip",
  ],
  [
    "an invalid response",
    { GIT_RESPONSE: "" },
    "Invalid response for the production main tip",
  ],
] as const)("Workers Builds fails closed on %s", (_, env, error) => {
  const result = run("--deploy", env);
  expect(result.exitCode).toBe(1);
  expect(result.stderr).toContain(error);
  expect(result.commands).toEqual([lookup]);
});

test("manual deployments, dry runs and migration-only runs skip the lookup", () => {
  const manual = run("--deploy", { WORKERS_CI: "", WORKERS_CI_COMMIT_SHA: "" });
  const dryRun = run("--dry-run", { WORKERS_CI_COMMIT_SHA: "" });
  const migration = run("--migrate", { WORKERS_CI_COMMIT_SHA: "" });
  expect(manual.exitCode).toBe(0);
  expect(manual.commands).toEqual([migrate, deploy]);
  expect(dryRun.exitCode).toBe(0);
  expect(dryRun.commands).toEqual([`wrangler deploy --dry-run ${config}`]);
  expect(migration.exitCode).toBe(0);
  expect(migration.commands).toEqual([migrate]);
});
