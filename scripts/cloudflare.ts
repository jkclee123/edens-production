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

if (import.meta.main) {
  const mode = process.argv[2];
  if (!["--deploy", "--migrate", "--dry-run"].includes(mode))
    throw new Error("Choose --deploy, --migrate or --dry-run");
  const { file } = targetConfig();
  const run = (...args: string[]) =>
    execFileSync("node_modules/.bin/wrangler", [...args, "--config", file], {
      stdio: "inherit",
    });
  if (mode !== "--dry-run") run("d1", "migrations", "apply", "DB", "--remote");
  if (mode !== "--migrate")
    run("deploy", ...(mode === "--dry-run" ? ["--dry-run"] : []));
}
