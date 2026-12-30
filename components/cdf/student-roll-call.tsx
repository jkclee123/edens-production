import { ChevronDown, Undo2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { closureStatus, lessons } from "@/lib/cdf/engine";
import { holidayName } from "@/lib/cdf/holidays";
import type { Data, Status } from "@/lib/cdf/types";
import { actionClass, Empty, primaryClass } from "./controls";
import {
  attendanceError,
  earliestDate,
  statusOptions,
} from "./edit/editChanges";
import {
  type AttendanceItem,
  actualTeacher,
  attendanceIndex,
  isSubstitute,
  teacherName,
} from "./view-data";

export type StudentMark = { studentId: string; marks: Record<string, Status> };
type Revision = number | string;
export type RollCallActions = {
  revision: Revision;
  save: (
    revision: Revision,
    date: string,
    mark: StudentMark
  ) => Promise<Revision>;
};

function studentRows(data: Data, date: string, teacherId?: string) {
  const index = attendanceIndex(data, [date], lessons(data, date, date), {
    teacherId,
    includePending: true,
  });
  return rollCallRows(
    data,
    date,
    data.students.flatMap((student) => {
      const items = index.get(student.id)?.get(date);
      return items ? [{ student, items }] : [];
    })
  );
}

export function rollCallRows(
  data: Data,
  date: string,
  rows: { student: Data["students"][number]; items: AttendanceItem[] }[],
  order: "time" | "attendance" = "time"
) {
  // Recording attendance for a classmate must not hide imported teacher leave.
  const historicalLeave = new Set<string>();
  for (const { items } of rows) {
    for (const item of items) {
      if (item.historical) historicalLeave.add(item.lesson.id);
    }
  }
  return rows.map(({ student, items }) => {
    const classes = items.map((item) => {
      const { lesson, historical } = item;
      const mark = lesson.attendance[student.id];
      const closed = lesson.cancelled
        ? "已取消"
        : (closureStatus(lesson) ??
          (historicalLeave.has(lesson.id) ||
          Object.values(lesson.attendance).includes("老師請假")
            ? "老師請假"
            : null));
      return {
        ...item,
        mark,
        closed,
        teacher: teacherName(data, actualTeacher(lesson)),
        editable:
          date >= earliestDate &&
          !lesson.cancelled &&
          !historical &&
          !holidayName(date) &&
          (!closed || mark === closed),
      };
    });
    if (order === "time")
      classes.sort(
        (a, b) =>
          a.lesson.start.localeCompare(b.lesson.start) ||
          a.lesson.id.localeCompare(b.lesson.id)
      );
    const active = classes.filter((item) => item.editable && !item.closed);
    const pending = active.filter((item) => item.mark === null);
    return { student, classes, active, pending };
  });
}

export type RollCallRow = ReturnType<typeof rollCallRows>[number];
type RollCallClass = RollCallRow["classes"][number];

// Keep the opening order even as saved marks arrive or the workspace refreshes.
export function useOpeningOrder<T>(rows: T[], id: (row: T) => string) {
  const [order] = useState(
    () => new Map(rows.map((row, index) => [id(row), index]))
  );
  return [...rows].sort(
    (a, b) => (order.get(id(a)) ?? Infinity) - (order.get(id(b)) ?? Infinity)
  );
}

type Write = {
  date: string;
  change: StudentMark;
  undo?: StudentMark;
  name: string;
};

export function useAttendanceSaves(
  actions: RollCallActions,
  onSaving?: (saving: boolean) => void
) {
  const queue = useRef<Write[]>([]);
  const [saving, setSaving] = useState<Write[]>([]);
  const [last, setLast] = useState<{
    revision: Revision;
    name: string;
    undo?: StudentMark;
  }>();
  const [error, setError] = useState("");

  // Rapid taps on different students must use successive server revisions.
  async function enqueue(write: Write) {
    const writes = queue.current;
    if (
      writes.some(
        ({ change }) =>
          change.studentId === write.change.studentId &&
          Object.keys(write.change.marks).some((id) =>
            Object.hasOwn(change.marks, id)
          )
      )
    )
      return;
    writes.push(write);
    setSaving([...writes]);
    if (writes.length > 1) return;
    onSaving?.(true);
    setError("");
    let revision = actions.revision;
    try {
      while (writes.length) {
        const { change, undo, name, date } = writes[0];
        revision = await actions.save(revision, date, change);
        setLast({ revision, name, undo });
        writes.shift();
        setSaving([...writes]);
      }
    } catch (cause) {
      const names = writes.map(({ name }) => name).join("、");
      setError(
        `${names} · ${cause instanceof Error ? cause.message : "未能儲存出席紀錄。"}${writes.length > 1 ? " 後續點名已暫停，請核對並重試。" : ""}`
      );
      writes.length = 0;
      setSaving([]);
    } finally {
      onSaving?.(false);
    }
  }

  return { enqueue, saving, last, error };
}

export function StudentRollCall({
  data,
  date,
  teacherId,
  actions,
  onSaving,
}: {
  data: Data;
  date: string;
  teacherId?: string;
  actions: RollCallActions;
  onSaving: (saving: boolean) => void;
}) {
  const rows = useMemo(
    () =>
      studentRows(data, date, teacherId).sort(
        (a, b) => Number(!!b.pending.length) - Number(!!a.pending.length)
      ),
    [data, date, teacherId]
  );
  const ordered = useOpeningOrder(rows, ({ student }) => student.id);
  const { enqueue, saving, last, error } = useAttendanceSaves(
    actions,
    onSaving
  );

  if (!rows.length) {
    const holiday = holidayName(date);
    return (
      <Empty>
        {holiday ? `${holiday}，固定課堂停課。` : "這天沒有學生需要點名。"}
      </Empty>
    );
  }
  const total = rows.filter(({ active }) => active.length).length;
  const done = total - rows.filter(({ pending }) => pending.length).length;
  const saved = last?.revision === actions.revision ? last : undefined;
  const undo = saved?.undo;
  return (
    <div className="min-w-0">
      <div className="sticky top-14 z-[5] -mx-4 border-b border-border bg-surface px-4 pb-2">
        <div className="flex min-h-10 items-center justify-between gap-1 text-sm">
          <strong className="shrink-0 tabular-nums">
            {done} / {total} 已點名
          </strong>
          <div
            role="status"
            className="flex min-w-0 items-center gap-2 text-xs text-text-muted"
          >
            {saving.length ? (
              `儲存中… (${saving.length})`
            ) : saved ? (
              <>
                <span className="truncate">
                  {saved.name} · {saved.undo ? "已儲存" : "已復原"}
                </span>
                {undo && (
                  <button
                    type="button"
                    className={actionClass}
                    onClick={() =>
                      void enqueue({ date, change: undo, name: saved.name })
                    }
                  >
                    <Undo2 size={14} aria-hidden="true" />
                    復原
                  </button>
                )}
              </>
            ) : (
              "自動儲存"
            )}
          </div>
        </div>
        {error && (
          <p role="alert" className="py-1 text-sm text-amber-300">
            {error}
          </p>
        )}
        <div className="h-1 overflow-hidden rounded-full bg-surface-elevated">
          <div
            className="h-full bg-emerald-400"
            style={{ width: `${total ? (100 * done) / total : 0}%` }}
          />
        </div>
      </div>
      <p className="mt-3 text-xs text-text-muted">
        輕觸課堂記錄出席，按箭嘴更改狀態。「全部標記」只會填寫待記錄的課堂。
      </p>
      <ul className="divide-y divide-border">
        {ordered.map(({ student, classes, active, pending }) => {
          const busy = saving.some(
            ({ change }) => change.studentId === student.id
          );
          function mark(targets: RollCallClass[], status: Status) {
            void enqueue({
              date,
              name: student.name,
              change: {
                studentId: student.id,
                marks: Object.fromEntries(
                  targets.map(({ lesson }) => [lesson.id, status])
                ),
              },
              undo: {
                studentId: student.id,
                marks: Object.fromEntries(
                  targets.map(({ lesson, mark }) => [lesson.id, mark])
                ),
              },
            });
          }
          const present = active.filter(({ mark }) => mark === "出席").length;
          return (
            <li key={student.id} className="py-3" aria-busy={busy}>
              <div className="mb-2 flex min-h-11 items-center justify-between gap-2">
                <h3 className="min-w-0 font-semibold wrap-anywhere">
                  {student.name}{" "}
                  <span className="text-xs font-normal text-text-muted">
                    {student.grade}
                  </span>
                </h3>
                {busy ? (
                  <span className="text-sm text-text-muted">儲存中…</span>
                ) : pending.length ? (
                  <label
                    className={`${primaryClass} relative min-h-11 shrink-0 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent`}
                  >
                    全部標記
                    <ChevronDown size={16} aria-hidden="true" />
                    <select
                      aria-label={`${student.name} 全部標記（${pending.length} 堂待記錄）`}
                      value=""
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value) mark(pending, value as Status);
                      }}
                    >
                      <option value="" disabled>
                        選擇全部 {pending.length} 堂的狀態
                      </option>
                      <MarkOptions
                        targets={pending}
                        studentId={student.id}
                        bulk
                      />
                    </select>
                  </label>
                ) : (
                  active.length > 0 && (
                    <span
                      className={`shrink-0 text-sm ${present === active.length ? "text-emerald-300" : "text-text-muted"}`}
                    >
                      {present === active.length
                        ? "全部已出席"
                        : `${present} / ${active.length} 堂出席`}
                    </span>
                  )
                )}
              </div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.75rem),1fr))] gap-2">
                {classes.map((item) => (
                  <ClassMark
                    key={item.lesson.id}
                    item={item}
                    student={student}
                    disabled={busy}
                    onChange={(status) => mark([item], status)}
                  />
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ClassMark({
  item,
  student,
  disabled,
  onChange,
}: {
  item: RollCallClass;
  student: Data["students"][number];
  disabled: boolean;
  onChange: (status: Status) => void;
}) {
  const { lesson, mark, closed, teacher, editable } = item;
  const pending = editable && !closed && !mark;
  const label = `${student.name} ${lesson.start} ${lesson.subject} ${teacher}`;
  const tone = closed
    ? "border-border text-text-muted"
    : mark === "出席"
      ? "border-emerald-700 bg-emerald-950/60 text-emerald-200"
      : mark
        ? "border-amber-800 bg-amber-950/40 text-amber-200"
        : "border-border bg-surface-elevated text-foreground hover:border-violet-400";
  return (
    <div
      className={`relative flex min-h-14 items-center rounded-lg border text-sm focus-within:outline-2 focus-within:outline-accent ${tone}`}
    >
      <div className="min-w-0 flex-1 px-2 py-1.5 wrap-anywhere">
        <span className="block font-medium">
          <span className="tabular-nums">{lesson.start}</span> {lesson.subject}
        </span>
        <span className="block text-xs">
          {teacher} · {mark || closed || "待記錄"}
          {closed && mark && mark !== closed ? `（${closed}）` : ""}
        </span>
      </div>
      {pending && (
        <button
          type="button"
          disabled={disabled}
          aria-label={`${label} 記錄出席`}
          className="absolute inset-y-0 right-10 left-0 rounded-l-lg"
          onClick={() => onChange("出席")}
        />
      )}
      {editable && (
        <label
          className={`flex w-10 shrink-0 items-center justify-center self-stretch ${pending ? "relative border-l border-border" : ""}`}
        >
          <ChevronDown size={16} aria-hidden="true" />
          <select
            aria-label={`${label} 出席狀態`}
            value={mark ?? ""}
            disabled={disabled}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            onChange={(event) =>
              onChange((event.target.value || null) as Status)
            }
          >
            <MarkOptions targets={[item]} studentId={student.id} />
          </select>
        </label>
      )}
    </div>
  );
}

export function MarkOptions({
  targets,
  studentId,
  bulk = false,
}: {
  targets: RollCallClass[];
  studentId: string;
  bulk?: boolean;
}) {
  return statusOptions.map(({ value, label }) => {
    if (bulk && !value) return null;
    const disabled = targets.some(({ lesson }) =>
      attendanceError(
        { ...lesson.attendance, [studentId]: (value || null) as Status },
        isSubstitute(lesson)
      )
    );
    return (
      <option key={value} value={value} disabled={disabled}>
        {bulk && (value === "出席" || value === "缺席") && "全部"}
        {label}
        {(value === "天氣" || value === "假期") && "（整堂停課）"}
        {value === "老師請假" && "（影響全班）"}
      </option>
    );
  });
}
