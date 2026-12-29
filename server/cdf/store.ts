import type {
  D1Database,
  D1PreparedStatement,
} from "@cloudflare/workers-types";
import { firstSlotEditDate } from "@/lib/cdf/changes";
import { today } from "@/lib/cdf/engine.js";
import type { Change, Data, DataDelta, Weekday } from "@/lib/cdf/types";

const tables = {
  students: "cdfStudents",
  teachers: "cdfTeachers",
  timetable: "cdfTimetable",
  lessons: "cdfLessons",
  historical_hours: "cdfHistoricalHours",
  historical_attendance: "cdfHistoricalAttendance",
} satisfies Record<keyof Data, string>;

type Bucket = keyof Data;
type MutableBucket = Exclude<Bucket, "historical_attendance">;
type SqlValue = string | number | null;
type SqlFilter = { sql: string; args: SqlValue[] };
type Filters = Partial<Record<Bucket, SqlFilter | true>>;
export type RawRow = { _id: string; position: number; value: string };
type Row<T> = Omit<RawRow, "value"> & { value: T };
type Rows = { [K in Bucket]: Row<Data[K][number]>[] };

const buckets = Object.keys(tables) as Bucket[];
const mutableBuckets = buckets.filter(
  (bucket): bucket is MutableBucket => bucket !== "historical_attendance"
);

export type Context = {
  memberId: string | null;
  cdfEditor: number | null;
  teacherId: string | null;
  stateId: string | null;
  revision: number | null;
  deltaBaseRevision: number | null;
};

export function contextQuery(db: D1Database, email: string) {
  return db
    .prepare(
      `
    SELECT member._id AS memberId, member.cdfEditor, assignment.teacherId,
           state._id AS stateId, state.revision, state.deltaBaseRevision
    FROM (SELECT ? AS email) AS actor
    LEFT JOIN crewEmails AS member ON member.normalizedEmail = actor.email
    LEFT JOIN cdfTeacherAssignments AS assignment ON assignment.normalizedEmail = actor.email
    LEFT JOIN cdfState AS state ON 1 = 1
    LIMIT 1
  `
    )
    .bind(email);
}

export async function loadContext(db: D1Database, email: string) {
  return (await contextQuery(db, email).first<Context>())!;
}

function filter(sql: string, ...args: SqlValue[]): SqlFilter {
  return { sql, args };
}

export function rowsQuery(
  db: D1Database,
  bucket: Bucket,
  selection: SqlFilter | true = true
) {
  return db
    .prepare(
      `
    SELECT _id, position, value FROM ${tables[bucket]}
    ${selection === true ? "" : `WHERE ${selection.sql}`}
    ORDER BY position, _creationTime, _id
  `
    )
    .bind(...(selection === true ? [] : selection.args));
}

export function parseRows<T>(rows: RawRow[]): Row<T>[] {
  return rows.map(({ value, ...row }) => ({
    ...row,
    value: JSON.parse(value),
  }));
}

async function loadRows(db: D1Database, filters: Filters, email?: string) {
  const selected = buckets.filter((bucket) => filters[bucket]);
  const queries = selected.map((bucket) =>
    rowsQuery(db, bucket, filters[bucket])
  );
  if (email !== undefined) queries.push(contextQuery(db, email));
  const results = await db.batch<RawRow | Context>(queries);
  const rawContext =
    email === undefined ? undefined : results.pop()?.results[0];
  const rows = Object.fromEntries(
    buckets.map((bucket) => {
      const index = selected.indexOf(bucket);
      return [
        bucket,
        index < 0 ? [] : parseRows(results[index].results as RawRow[]),
      ];
    })
  ) as Rows;
  return { rows, context: rawContext as Context | undefined };
}

const allRows: Filters = {
  students: true,
  teachers: true,
  timetable: true,
  lessons: true,
  historical_hours: true,
  historical_attendance: true,
};

function valuesFrom(rows: Rows): Data {
  return Object.fromEntries(
    buckets.map((bucket) => [bucket, rows[bucket].map(({ value }) => value)])
  ) as Data;
}

export async function loadCdfData(db: D1Database, email: string) {
  const { rows, context } = await loadRows(db, allRows, email);
  return { data: valuesFrom(rows), context: context! };
}

const weekdays: Weekday[] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function lessonDateFilters(date: string): Filters {
  const weekday = weekdays[new Date(date).getUTCDay()];
  const sameDate = filter("json_extract(value, '$.date') = ?", date);
  return {
    students: true,
    teachers: true,
    timetable:
      weekday && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? filter("json_extract(value, '$.day') = ?", weekday)
        : undefined,
    lessons: sameDate,
    historical_hours: sameDate,
  };
}

function changeFilters(change: Change): Filters {
  switch (change.kind) {
    case "student":
      return {
        students: filter("json_extract(value, '$.id') = ?", change.value.id),
      };
    case "teacher":
      return {
        teachers: filter("json_extract(value, '$.id') = ?", change.value.id),
      };
    case "lesson":
    case "transfer":
      return lessonDateFilters(change.value.date);
    case "slot":
    case "slots":
      return {
        students: true,
        teachers: true,
        timetable: true,
        lessons: filter(
          "json_extract(value, '$.date') >= ?",
          firstSlotEditDate(change)
        ),
      };
  }
}

export async function loadCdfForChange(
  db: D1Database,
  change: Change,
  email: string
) {
  const { rows, context } = await loadRows(db, changeFilters(change), email);
  return { rows, data: valuesFrom(rows), context: context! };
}

export async function loadCdfForLessonDate(
  db: D1Database,
  date: string,
  email?: string,
  includeHistoricalAttendance = false
) {
  const filters = lessonDateFilters(date);
  if (includeHistoricalAttendance)
    filters.historical_attendance = filters.lessons;
  const { rows, context } = await loadRows(db, filters, email);
  return { rows, data: valuesFrom(rows), context };
}

export async function loadCdfDelta(
  db: D1Database,
  revision: number,
  email: string
) {
  const selection = filter("changedRevision > ?", revision);
  const filters = Object.fromEntries(
    mutableBuckets.map((bucket) => [bucket, selection])
  );
  const { rows, context } = await loadRows(db, filters, email);
  const delta: DataDelta = Object.fromEntries(
    mutableBuckets
      .filter((bucket) => rows[bucket].length)
      .map((bucket) => [
        bucket,
        rows[bucket].map(({ position, value }) => ({ position, value })),
      ])
  );
  return { delta, context: context! };
}

// Match object values regardless of key order, including imported JSON.
function orderedJson(value: unknown) {
  return JSON.stringify(value, (_, child) =>
    child && typeof child === "object" && !Array.isArray(child)
      ? Object.fromEntries(
          Object.keys(child)
            .sort()
            .map((key) => [key, child[key]])
        )
      : child
  );
}

type RowEdit = {
  _id: string;
  position: number | null;
  offset: number;
  value: unknown;
};

function rowEdits<T>(previous: Row<T>[], values: T[]): RowEdit[] {
  // CDF edits preserve existing positions and only append new rows.
  if (values.length < previous.length)
    throw new Error("Cannot remove CDF records.");

  const edits: RowEdit[] = [];
  for (const [index, prior] of previous.entries()) {
    const value = values[index];
    if (
      prior.value !== value &&
      orderedJson(prior.value) !== orderedJson(value)
    ) {
      edits.push({
        _id: prior._id,
        position: prior.position,
        offset: 0,
        value,
      });
    }
  }
  for (const [offset, value] of values.slice(previous.length).entries()) {
    edits.push({ _id: crypto.randomUUID(), position: null, offset, value });
  }
  return edits;
}

type GuardedWrite = (sql: string, args: SqlValue[]) => D1PreparedStatement;

export function writeCdf(
  prepare: GuardedWrite,
  rows: Rows,
  data: Data,
  revision: number,
  at: number
) {
  const edits = {
    students: rowEdits(rows.students, data.students),
    teachers: rowEdits(rows.teachers, data.teachers),
    timetable: rowEdits(rows.timetable, data.timetable),
    lessons: rowEdits(rows.lessons, data.lessons),
    historical_hours: rowEdits(rows.historical_hours, data.historical_hours),
  };
  return mutableBuckets.flatMap((bucket) => {
    if (!edits[bucket].length) return [];
    const table = tables[bucket];
    return [
      prepare(
        `
      WITH lastPosition AS MATERIALIZED (SELECT COALESCE(MAX(position), -1) AS position FROM ${table})
      INSERT INTO ${table} (_id, _creationTime, position, value, changedRevision)
      SELECT edit.value ->> '$._id', ?,
             COALESCE(edit.value ->> '$.position', lastPosition.position + 1 + (edit.value ->> '$.offset')),
             edit.value -> '$.value', ?
      FROM json_each(?) AS edit CROSS JOIN lastPosition
      WHERE committed
      ON CONFLICT(_id) DO UPDATE SET value = excluded.value, changedRevision = excluded.changedRevision
    `,
        [at, revision, JSON.stringify(edits[bucket])]
      ),
    ];
  });
}

type Commit = {
  stateId: string;
  revision: number;
  actor: string;
  kind: string;
  targets: string[];
  at: number;
  trackDelta?: boolean;
  guard: SqlFilter;
  writes: (prepare: GuardedWrite) => D1PreparedStatement[];
};

export async function commitChange(db: D1Database, change: Commit) {
  const {
    stateId,
    revision,
    actor,
    kind,
    targets,
    at,
    guard,
    trackDelta,
    writes,
  } = change;
  const auditId = crypto.randomUUID();
  const begin = db
    .prepare(
      `
    INSERT INTO cdfAudit (_id, _creationTime, revision, actor, kind, targets, at, date)
    SELECT ?, ?, revision + 1, ?, ?, ?, ?, ? FROM cdfState
    WHERE _id = ? AND revision = ? AND (${guard.sql})
  `
    )
    .bind(
      auditId,
      at,
      actor,
      kind,
      JSON.stringify(targets),
      at,
      today(new Date(at)),
      stateId,
      revision,
      ...guard.args
    );

  // A failed compare-and-swap leaves no audit row, so the rest of the
  // transaction becomes a no-op. Any SQL failure rolls back the entire batch.
  const prepare: GuardedWrite = (sql, args) =>
    db
      .prepare(
        sql.replace(
          /\bcommitted\b/g,
          "EXISTS (SELECT 1 FROM cdfAudit WHERE _id = ?)"
        )
      )
      .bind(...args, auditId);
  const finish = prepare(
    `
    UPDATE cdfState
    SET revision = revision + 1
        ${trackDelta ? ", deltaBaseRevision = COALESCE(deltaBaseRevision, revision)" : ""}
    WHERE _id = ? AND committed
  `,
    [stateId]
  );

  const [audit] = await db.batch([begin, ...writes(prepare), finish]);
  return audit.meta.changes === 1;
}
