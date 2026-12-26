import { Database } from "bun:sqlite";

const crewSql = await Bun.file(
  new URL("../migrations/0001_crew.sql", import.meta.url)
).text();
const cdfSql = await Bun.file(
  new URL("../migrations/0002_cdf.sql", import.meta.url)
).text();

const tables = {
  students: "cdfStudents",
  teachers: "cdfTeachers",
  timetable: "cdfTimetable",
  lessons: "cdfLessons",
  historical_hours: "cdfHistoricalHours",
  historical_attendance: "cdfHistoricalAttendance",
};
const jsonColumns = new Set(["value", "targets"]);

export function openCdf({ seed, crew = [], bytesRead = Infinity } = {}) {
  const sqlite = new Database(":memory:");
  sqlite.exec(crewSql);
  sqlite.exec(cdfSql);
  let nextCreationTime = 0;
  const queries = [];

  function prepare(sql, args = []) {
    return {
      sql,
      bind: (...values) => prepare(sql, values),
      execute() {
        queries.push(sql);
        const statement = sqlite.query(sql);
        if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) {
          return {
            results: statement.all(...args),
            meta: { changes: 0 },
            success: true,
          };
        }
        const { changes } = statement.run(...args);
        return { results: [], meta: { changes }, success: true };
      },
      async first() {
        return this.execute().results[0] ?? null;
      },
      async all() {
        return this.execute();
      },
      async run() {
        return this.execute();
      },
    };
  }

  const db = {
    prepare,
    async batch(statements) {
      return sqlite.transaction(() => {
        const results = statements.map((statement) => statement.execute());
        const bytes = results.reduce(
          (total, { results }) =>
            total + Buffer.byteLength(JSON.stringify(results)),
          0
        );
        if (bytes > bytesRead) throw new Error("Fixture read limit exceeded");
        return results;
      })();
    },
  };

  function columnsAndValues(fields) {
    const columns = Object.keys(fields);
    const values = columns.map((column) =>
      jsonColumns.has(column) ? JSON.stringify(fields[column]) : fields[column]
    );
    return [columns, values];
  }

  function insert(table, fields) {
    const _id = crypto.randomUUID();
    const [columns, values] = columnsAndValues({
      _id,
      _creationTime: ++nextCreationTime,
      ...fields,
    });
    sqlite
      .query(
        `INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
      )
      .run(...values);
    return _id;
  }

  function patch(table, id, fields) {
    const [columns, values] = columnsAndValues(fields);
    sqlite
      .query(
        `UPDATE ${table} SET ${columns.map((column) => `${column} = ?`).join(", ")} WHERE _id = ?`
      )
      .run(...values, id);
  }

  function addCrew(email) {
    return insert("crewEmails", {
      email,
      normalizedEmail: email,
      createdAt: 0,
    });
  }

  function removeCrew(email) {
    sqlite.query("DELETE FROM crewEmails WHERE normalizedEmail = ?").run(email);
  }

  for (const email of crew) addCrew(email);
  if (seed) {
    for (const [bucket, table] of Object.entries(tables)) {
      for (const [position, value] of (seed[bucket] ?? []).entries()) {
        insert(table, { position, value });
      }
    }
    insert("cdfState", { revision: 1 });
    insert("cdfAudit", {
      revision: 1,
      actor: "migration",
      kind: "import",
      targets: [],
      at: 0,
      date: "1970-01-01",
    });
  }

  return {
    db,
    sqlite,
    queries,
    insert,
    patch,
    addCrew,
    removeCrew,
    audit: () =>
      sqlite
        .query("SELECT * FROM cdfAudit ORDER BY revision")
        .all()
        .map((row) => ({ ...row, targets: JSON.parse(row.targets) })),
  };
}
