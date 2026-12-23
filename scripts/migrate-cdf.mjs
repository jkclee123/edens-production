import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ConvexHttpClient } from "convex/browser";
import { ConvexError, convexToJson } from "convex/values";
import { totals, validate } from "../lib/cdf/engine.js";

const buckets = [
  "students",
  "teachers",
  "timetable",
  "lessons",
  "historical_hours",
  "historical_attendance",
];

const usage =
  "Usage: node scripts/migrate-cdf.mjs <source data directory> [--check-source | --apply | --reconcile]";

class MigrationError extends Error {}

async function readData(directory) {
  const entries = await Promise.all(buckets.map(async (bucket) => {
    const file = `${bucket}.jsonl`;
    let contents;
    try {
      contents = await readFile(join(directory, file), "utf8");
    } catch {
      throw new MigrationError(`Could not read ${file}.`);
    }

    const rows = [];
    for (const [index, line] of contents.split(/\r?\n/).entries()) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line));
      } catch {
        throw new MigrationError(`Invalid JSON in ${file} at line ${index + 1}.`);
      }
    }
    return [bucket, rows];
  }));

  return Object.fromEntries(entries);
}

function summarize(data) {
  const months = new Set([...data.lessons, ...data.historical_hours].map(
    ({ date }) => date.slice(0, 7),
  ));
  return {
    records: Object.fromEntries(buckets.map((key) => [key, data[key].length])),
    monthly_hours: Object.fromEntries([...months].sort().map((month) => [
      month,
      totals(data, month).reduce((sum, row) => sum + row.hours, 0),
    ])),
  };
}

function connect() {
  const url = process.env.CDF_CONVEX_URL;
  const key = process.env.CDF_CONVEX_ADMIN_KEY ?? process.env.CONVEX_DEPLOY_KEY;
  if (!url || !key) {
    throw new MigrationError("Set CDF_CONVEX_URL and CDF_CONVEX_ADMIN_KEY or CONVEX_DEPLOY_KEY.");
  }
  if (!url.startsWith("https://") && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(url)) {
    throw new MigrationError("Use HTTPS for a remote Convex deployment.");
  }
  const client = new ConvexHttpClient(url, {
    logger: false,
    fetch: (input, options) => fetch(input, { ...options, redirect: "error" }),
  });
  client.setAdminAuth(key);
  return client;
}

async function main() {
  const [directory, mode = "--check-source", ...extras] = process.argv.slice(2);
  if (!directory || extras.length || !["--check-source", "--apply", "--reconcile"].includes(mode)) {
    throw new MigrationError(usage);
  }
  const source = await readData(directory);
  const problems = validate(source);
  if (problems.length) {
    throw new MigrationError(`The source failed CDF validation with ${problems.length} issue(s).`);
  }

  const report = summarize(source);
  if (mode === "--check-source") {
    console.log(JSON.stringify(report));
    return;
  }

  const convex = connect();
  let imported;
  if (mode === "--apply") {
    try {
      ({ imported } = await convex.function("cdfMigration:seed", undefined, { data: source }));
    } catch (error) {
      if (error instanceof ConvexError && error.data === "CDF_RECORDS_ALREADY_EXIST") {
        throw new MigrationError("CDF records already exist and differ from the source.");
      }
      throw error;
    }
  }

  const result = await convex.function("cdfMigration:snapshot");
  const differences = buckets.filter((key) =>
    JSON.stringify(convexToJson(source[key])) !== JSON.stringify(convexToJson(result.data[key]))
  );
  if (!result.revision) throw new MigrationError("No CDF migration found.");
  if (differences.length) {
    throw new MigrationError(`Reconciliation failed for ${differences.join(", ")}.`);
  }
  console.log(JSON.stringify({ ...report, revision: result.revision, imported, reconciled: true }));
}

main().catch((error) => {
  const message = error instanceof MigrationError ? error.message : "CDF migration request failed.";
  console.error(message);
  process.exitCode = 1;
});
