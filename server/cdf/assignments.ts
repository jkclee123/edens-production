import type { D1Database } from "@cloudflare/workers-types";
import { CDF_OWNER_EMAIL } from "@/lib/cdf/editor";
import type { Teacher } from "@/lib/cdf/types";
import { CdfError, forbidden, notInitialized, staleRevision } from "./errors";
import {
  commitChange,
  contextQuery,
  loadContext,
  parseRows,
  rowsQuery,
  type Context,
  type RawRow,
} from "./store";

export type AccountAccess =
  | { kind: "unlinked" }
  | { kind: "teacher"; teacherId: string }
  | { kind: "editor" };

type Account = {
  _id: string;
  name: string;
  email: string;
  normalizedEmail: string;
  cdfEditor: number | null;
  teacherId: string | null;
};

export async function listAssignments(db: D1Database, email: string) {
  if (email !== CDF_OWNER_EMAIL) throw forbidden();

  const [access, users, teachers] = await db.batch([
    contextQuery(db, email),
    db.prepare(`
      SELECT users._id, users.name, users.email, users.normalizedEmail,
             member.cdfEditor, assignment.teacherId
      FROM users
      JOIN crewEmails AS member USING (normalizedEmail)
      LEFT JOIN cdfTeacherAssignments AS assignment USING (normalizedEmail)
      ORDER BY users._creationTime, users.rowid
    `),
    rowsQuery(db, "teachers"),
  ]);
  const context = access.results[0] as Context;
  if (!context.memberId) throw forbidden();

  return {
    revision: context.revision ?? 0,
    users: (users.results as Account[]).map((user) => {
      const isOwner = user.normalizedEmail === CDF_OWNER_EMAIL;
      return {
        id: user._id,
        name: user.name,
        email: user.email,
        isOwner,
        canEdit: isOwner || user.cdfEditor === 1,
        teacherId: isOwner ? null : user.teacherId,
      };
    }),
    teachers: parseRows<Teacher>(teachers.results as RawRow[]).map(
      ({ value: { id, name, active } }) => ({ id, name, active })
    ),
  };
}

type Target = {
  normalizedEmail: string;
  memberId: string | null;
  cdfEditor: number | null;
  assignmentId: string | null;
  teacherId: string | null;
};

type Claim = { assignmentId: string; normalizedEmail: string; active: number };

function invalidAssignment(message: string) {
  return new CdfError(400, message);
}

export async function updateAccountAccess(
  db: D1Database,
  email: string,
  revision: number,
  userId: string,
  access: AccountAccess
) {
  if (email !== CDF_OWNER_EMAIL) throw forbidden();

  const teacherId = access.kind === "teacher" ? access.teacherId : null;
  const [actorRows, targetRows, teacherRows, claimantRows] = await db.batch([
    contextQuery(db, email),
    db
      .prepare(
        `
      SELECT users.normalizedEmail, member._id AS memberId, member.cdfEditor,
             assignment._id AS assignmentId, assignment.teacherId
      FROM users
      LEFT JOIN crewEmails AS member USING (normalizedEmail)
      LEFT JOIN cdfTeacherAssignments AS assignment USING (normalizedEmail)
      WHERE users._id = ?
    `
      )
      .bind(userId),
    db
      .prepare(
        "SELECT 1 FROM cdfTeachers WHERE json_extract(value, '$.id') = ?"
      )
      .bind(teacherId),
    db
      .prepare(
        `
      SELECT assignment._id AS assignmentId, assignment.normalizedEmail,
             EXISTS (
               SELECT 1 FROM crewEmails JOIN users USING (normalizedEmail)
               WHERE crewEmails.normalizedEmail = assignment.normalizedEmail
             ) AS active
      FROM cdfTeacherAssignments AS assignment WHERE teacherId = ?
    `
      )
      .bind(teacherId),
  ]);
  const actor = actorRows.results[0] as Context;
  const target = targetRows.results[0] as Target | undefined;
  const claimant = claimantRows.results[0] as Claim | undefined;
  if (!actor.memberId) throw forbidden();
  if (!actor.stateId) throw notInitialized();
  if (actor.revision !== revision) throw staleRevision();
  if (!target) throw invalidAssignment("找不到所選的 Eden 帳戶。");

  const {
    normalizedEmail,
    memberId,
    assignmentId,
    teacherId: previousTeacherId,
  } = target;
  if (normalizedEmail === CDF_OWNER_EMAIL) {
    throw invalidAssignment("無法變更 CDF 管理者的權限。");
  }
  if (!memberId) throw invalidAssignment("所選的 Eden 帳戶已不在成員名單內。");

  const canEdit = access.kind === "editor";
  const teacherChanged = previousTeacherId !== teacherId;
  const editorChanged = (target.cdfEditor === 1) !== canEdit;
  const otherClaim =
    claimant && claimant.normalizedEmail !== normalizedEmail
      ? claimant
      : undefined;

  if (teacherId !== null && !teacherRows.results.length) {
    throw invalidAssignment("找不到所選的 CDF 教師。");
  }
  if (otherClaim?.active && otherClaim.normalizedEmail !== CDF_OWNER_EMAIL) {
    throw invalidAssignment("此教師已連結至另一個 Eden 帳戶。");
  }
  if (!teacherChanged && !editorChanged) return { revision };

  const targets: string[] = [];
  if (teacherChanged && previousTeacherId !== null)
    targets.push(previousTeacherId);
  if (teacherChanged && teacherId !== null) targets.push(teacherId);
  if (editorChanged) targets.push(normalizedEmail);
  const at = Date.now();
  const otherEmail = otherClaim?.normalizedEmail ?? null;

  const committed = await commitChange(db, {
    stateId: actor.stateId,
    revision,
    actor: email,
    kind: editorChanged ? "accountAccess" : "teacherAssignment",
    targets,
    at,
    guard: {
      sql: `
        EXISTS (SELECT 1 FROM crewEmails WHERE normalizedEmail = ?)
        AND EXISTS (
          SELECT 1 FROM users JOIN crewEmails USING (normalizedEmail)
          WHERE users._id = ? AND crewEmails._id = ? AND users.normalizedEmail = ?
            AND crewEmails.cdfEditor IS ?
        )
        AND (? IS NULL OR ? = ? OR NOT EXISTS (
          SELECT 1 FROM crewEmails JOIN users USING (normalizedEmail)
          WHERE crewEmails.normalizedEmail = ?
        ))
      `,
      args: [
        email,
        userId,
        memberId,
        normalizedEmail,
        target.cdfEditor,
        otherEmail,
        otherEmail,
        CDF_OWNER_EMAIL,
        otherEmail,
      ],
    },
    writes(prepare) {
      const statements = [];
      if (otherClaim) {
        statements.push(
          prepare(
            "DELETE FROM cdfTeacherAssignments WHERE _id = ? AND committed",
            [otherClaim.assignmentId]
          )
        );
      }
      if (teacherChanged) {
        if (teacherId === null) {
          statements.push(
            prepare(
              "DELETE FROM cdfTeacherAssignments WHERE _id = ? AND committed",
              [assignmentId]
            )
          );
        } else {
          statements.push(
            prepare(
              `
            INSERT INTO cdfTeacherAssignments (_id, _creationTime, normalizedEmail, teacherId)
            SELECT ?, ?, ?, ? WHERE committed
            ON CONFLICT(_id) DO UPDATE SET teacherId = excluded.teacherId
          `,
              [
                assignmentId ?? crypto.randomUUID(),
                at,
                normalizedEmail,
                teacherId,
              ]
            )
          );
        }
      }
      if (editorChanged) {
        statements.push(
          prepare(
            "UPDATE crewEmails SET cdfEditor = ? WHERE _id = ? AND committed",
            [canEdit ? 1 : null, memberId]
          )
        );
      }
      return statements;
    },
  });
  if (!committed) {
    if (!(await loadContext(db, email)).memberId) throw forbidden();
    throw staleRevision();
  }
  return { revision: revision + 1 };
}
