"use client";

import { useState } from "react";
import { Select } from "@/components/ui";
import { closureStatus } from "@/lib/cdf/engine";
import type { Data, Lesson, Status } from "@/lib/cdf/types";
import { actionClass, primaryClass } from "./controls";
import { attendanceError, statusOptions } from "./edit/editChanges";
import { isSubstitute, studentName } from "./view-data";

export type AttendanceSave = (
  revision: string,
  lesson: Lesson,
  attendance: Lesson["attendance"]
) => Promise<void>;

export function AttendanceForm({
  data,
  lesson,
  revision,
  onSave,
}: {
  data: Data;
  lesson: Lesson;
  revision: string;
  onSave: AttendanceSave;
}) {
  const [draft, setDraft] = useState<{
    original: Lesson["attendance"];
    marks: Lesson["attendance"];
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{
    revision: string;
    marks: Lesson["attendance"];
  } | null>(null);
  const roster = Object.keys(lesson.attendance);
  const original =
    saved?.revision === revision ? saved.marks : lesson.attendance;
  const marks = draft?.marks ?? original;
  const changed = roster.some((id) => marks[id] !== original[id]);
  const stale =
    draft && roster.some((id) => draft.original[id] !== original[id]);
  const substitute = isSubstitute(lesson);
  const options = substitute
    ? statusOptions.filter(({ value }) => value !== "老師請假")
    : statusOptions;
  const invalid = attendanceError(marks, substitute);
  const closure = closureStatus({ date: lesson.date, attendance: marks });

  function update(marks: Lesson["attendance"]) {
    setDraft({ original: draft?.original ?? original, marks });
    setError("");
  }

  return (
    <form
      className="border-t border-border pt-2"
      onSubmit={async (event) => {
        event.preventDefault();
        if (saving || stale || invalid || !changed) return;
        setSaving(true);
        setError("");
        try {
          await onSave(revision, lesson, marks);
          setDraft(null);
          setSaved({ revision, marks });
        } catch (error) {
          setError(
            error instanceof Error ? error.message : "無法儲存出席紀錄。"
          );
        } finally {
          setSaving(false);
        }
      }}
    >
      <fieldset disabled={saving} className="grid gap-2">
        <legend className="sr-only">{lesson.subject} 點名</legend>
        <div className="ml-auto w-36">
          <Select
            aria-label="全班點名"
            options={[{ value: "none", label: "全班標記為…" }, ...options]}
            value="none"
            onChange={(event) => {
              const value = event.target.value;
              if (value !== "none") {
                const status = (value || null) as Status;
                update(Object.fromEntries(roster.map((id) => [id, status])));
              }
            }}
          />
        </div>
        <ul className="divide-y divide-border">
          {roster.map((id) => {
            const name = studentName(data, id);
            const grade = data.students.find(
              (student) => student.id === id
            )?.grade;
            return (
              <li key={id} className="grid grid-cols-2 items-center gap-2 py-2">
                <span className="min-w-0 wrap-anywhere text-sm">
                  {name}{" "}
                  {grade && (
                    <span className="text-xs text-text-muted">{grade}</span>
                  )}
                </span>
                <Select
                  aria-label={`${name}${grade ? `（${grade}）` : ""}的出席狀態`}
                  options={options}
                  value={marks[id] ?? ""}
                  onChange={(event) =>
                    update({
                      ...marks,
                      [id]: (event.target.value || null) as Status,
                    })
                  }
                />
              </li>
            );
          })}
        </ul>
        {stale ? (
          <div className="space-y-2 text-sm text-amber-300">
            <p role="alert">出席紀錄已更新，請載入最新紀錄後重新點名。</p>
            <button
              type="button"
              className={actionClass}
              onClick={() => {
                setDraft(null);
                setError("");
              }}
            >
              載入最新紀錄
            </button>
          </div>
        ) : (
          <>
            {changed && closure && !invalid && (
              <p role="status" className="text-sm text-text-muted">
                {closure}停課，整堂課不計入教學時數。
              </p>
            )}
            {(error || invalid) && (
              <p role="alert" className="text-sm text-amber-300">
                {error || invalid}
              </p>
            )}
            {saved && !draft && (
              <p role="status" className="text-sm text-emerald-300">
                出席紀錄已儲存。
              </p>
            )}
            <button
              type="submit"
              className={`${primaryClass} justify-self-end disabled:opacity-60`}
              disabled={!changed || !!invalid}
            >
              {saving ? "儲存中…" : "儲存出席紀錄"}
            </button>
          </>
        )}
      </fieldset>
    </form>
  );
}
