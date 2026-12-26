import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

export function targetConfig() {
  const target = process.env.EDENS_TARGET;
  if (target !== "staging" && target !== "production")
    throw new Error("Set EDENS_TARGET to staging or production");
  const databaseId = process.env.D1_DATABASE_ID;
  if (
    !databaseId ||
    !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(databaseId)
  )
    throw new Error("Set D1_DATABASE_ID for the selected environment");
  const config = JSON.parse(readFileSync("dist/server/wrangler.json", "utf8"));
  const name = "edens-" + target;
  config.name = name;
  const db = config.d1_databases.find(
    (binding: { binding: string }) => binding.binding === "DB"
  );
  db.database_id = databaseId;
  db.database_name = name;
  const bucket = name + "-photos";
  config.r2_buckets.find(
    (binding: { binding: string }) => binding.binding === "PHOTOS"
  ).bucket_name = bucket;
  if (target === "staging" || process.env.ENABLE_CRONS !== "true")
    config.triggers = { crons: [] };
  const file = "dist/server/" + target + ".json";
  writeFileSync(file, JSON.stringify(config));
  return { file, bucket };
}

function workersBuildIsCurrent() {
  if (
    process.env.EDENS_TARGET !== "production" ||
    process.env.WORKERS_CI_BRANCH !== "main"
  )
    throw new Error(
      "Workers Builds deployments require EDENS_TARGET=production and WORKERS_CI_BRANCH=main"
    );

  const sha = process.env.WORKERS_CI_COMMIT_SHA;
  if (!sha || !/^[\da-f]{40}$/i.test(sha))
    throw new Error(
      "Workers Builds deployments require a valid WORKERS_CI_COMMIT_SHA"
    );

  let remote: string;
  try {
    remote = execFileSync(
      "git",
      [
        "ls-remote",
        "--exit-code",
        "https://github.com/jkclee123/edens-production.git",
        "refs/heads/main",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );
  } catch (cause) {
    throw new Error("Could not look up the production main tip", { cause });
  }
  const tip = /^([\da-f]{40})\trefs\/heads\/main$/i.exec(remote.trim())?.[1];
  if (!tip) throw new Error("Invalid response for the production main tip");

  if (tip.toLowerCase() === sha.toLowerCase()) return true;
  console.log(`Skipping superseded production commit ${sha} (main is ${tip})`);
  return false;
}

if (import.meta.main) {
  const mode = process.argv[2];
  if (!["--deploy", "--migrate", "--dry-run"].includes(mode))
    throw new Error("Choose --deploy, --migrate or --dry-run");
  if (
    mode === "--deploy" &&
    process.env.WORKERS_CI === "1" &&
    !workersBuildIsCurrent()
  )
    process.exit(0);
  const { file } = targetConfig();
  const run = (...args: string[]) =>
    execFileSync("node_modules/.bin/wrangler", [...args, "--config", file], {
      stdio: "inherit",
    });
  if (mode !== "--dry-run") run("d1", "migrations", "apply", "DB", "--remote");
  if (mode !== "--migrate")
    run("deploy", ...(mode === "--dry-run" ? ["--dry-run"] : []));
}
