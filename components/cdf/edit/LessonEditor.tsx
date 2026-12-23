"use client";

import { useState } from "react";
import { Button, Input, Select } from "@/components/ui";
import { hours, lessons, today } from "@/lib/cdf/engine";
import type { Data, Lesson, Status, Student } from "@/lib/cdf/types";
import {
  actualTeacher,
  displayLessonNotes,
  lessonTime,
  teacherName,
} from "../view-data";
import {
  Check,
  fieldGrid,
  Notes,
  panel,
  StudentPicker,
  TeacherField,
  TimeFields,
} from "./EditorFields";
import { EditorForm, type SaveState } from "./EditorForm";
import {
  attendanceError,
  checkTime,
  earliestDate,
  lessonTransfer,
  newClassId,
  retainedDate,
  statusOptions,
} from "./editChanges";

type LessonDraft = Omit<Lesson, "id" | "class_id" | "planned">;

function statusValue(value: string): Status {
  return (value || null) as Status;
}

function studentLabel({ name, grade }: Student) {
  return grade ? `${name}（${grade}）` : name;
}

export function LessonEditor({
  data,
  value,
  date,
  state,
}: {
  data: Data;
  value?: Lesson;
  date?: string;
  state: SaveState;
}) {
  const [draft, setDraft] = useState<LessonDraft>({
    date: value?.date ?? retainedDate(date ?? today()),
    subject: value?.subject ?? "",
    start: value?.start ?? "",
    end: value?.end ?? "",
    scheduled_teacher: value?.scheduled_teacher ?? "",
    ...(value?.actual_teacher !== undefined && {
      actual_teacher: value.actual_teacher,
    }),
    ...(value?.notes !== undefined && { notes: value.notes }),
    attendance: value?.attendance ?? {},
    cancelled: value?.cancelled ?? false,
  });
  const originalRoster = Object.keys(value?.attendance ?? {});
  const [roster, setRoster] = useState(originalRoster);
  const [bulk, setBulk] = useState("none");
  const [studentId, setStudentId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const attendance = Object.fromEntries(
    roster.map((id) => [id, draft.attendance[id] ?? null])
  );
  const sameRoster =
    roster.length === originalRoster.length &&
    originalRoster.every((id) => roster.includes(id));
  const canTransfer = Boolean(
    value && !value.cancelled && !draft.cancelled && sameRoster && roster.length
  );
  const dayLessons = canTransfer
    ? lessons(data, draft.date, draft.date).filter(
        (lesson) => lesson.id !== value?.id && !lesson.cancelled
      )
    : [];
  const destinations = dayLessons.filter(
    (lesson) => !Object.hasOwn(lesson.attendance, studentId)
  );
  const destination = destinations.find(
    (lesson) => lesson.id === destinationId
  );
  const rosterPeople = data.students.filter(({ id }) => roster.includes(id));
  const transferStudent = rosterPeople.find(({ id }) => id === studentId);
  const transfer =
    transferStudent && destination && canTransfer
      ? { student: transferStudent, destination }
      : null;
  const effectiveAttendance = transfer
    ? Object.fromEntries(
        Object.entries(attendance).filter(([id]) => id !== transfer.student.id)
      )
    : attendance;
  const substitute =
    draft.actual_teacher && draft.actual_teacher !== draft.scheduled_teacher
      ? draft.actual_teacher
      : "";
  const problem = attendanceError(effectiveAttendance, Boolean(substitute));
  const credited = hours({
    cancelled: draft.cancelled,
    attendance: effectiveAttendance,
  });

  function update(fields: Partial<LessonDraft>) {
    setDraft((previous) => ({ ...previous, ...fields }));
  }

  function resetTransfer() {
    setStudentId("");
    setDestinationId("");
  }

  return (
    <EditorForm
      state={state}
      disabled={Boolean(studentId && !transfer)}
      build={() => {
        const subject = draft.subject.trim();
        if (!subject) throw new Error("請輸入科目或課堂名稱。");
        checkTime(draft.start, draft.end);
        if (problem && !draft.cancelled) throw new Error(problem);
        const classId = value?.class_id ?? newClassId(data);
        const lesson: Lesson = {
          ...draft,
          subject,
          class_id: classId,
          id: `${draft.date}:${classId}`,
          attendance,
        };
        return transfer
          ? lessonTransfer(lesson, transfer.destination, transfer.student)
          : { kind: "lesson", value: lesson };
      }}
    >
      <div className={fieldGrid}>
        <Input
          label="上課日期"
          type="date"
          min={earliestDate}
          required
          readOnly={Boolean(value)}
          value={draft.date}
          onChange={(event) => update({ date: event.target.value })}
        />
        <Input
          label="科目／課堂名稱"
          required
          value={draft.subject}
          onChange={(event) => update({ subject: event.target.value })}
        />
        <TimeFields
          start={draft.start}
          end={draft.end}
          onStart={(start) => update({ start })}
          onEnd={(end) => update({ end })}
        />
        <TeacherField
          label="原定教師"
          teachers={data.teachers}
          value={draft.scheduled_teacher}
          retained={value?.scheduled_teacher}
          onChange={(scheduled_teacher) =>
            update({
              scheduled_teacher,
              ...(draft.actual_teacher != null && {
                actual_teacher: substitute || scheduled_teacher,
              }),
            })
          }
        />
        <TeacherField
          label="代課教師"
          teachers={data.teachers.filter(
            (teacher) => teacher.id !== draft.scheduled_teacher
          )}
          value={substitute}
          retained={value?.actual_teacher}
          onChange={(actual_teacher) =>
            update({
              actual_teacher: actual_teacher || draft.scheduled_teacher || null,
            })
          }
          none="沒有代課"
        />
      </div>

      <Check
        checked={draft.cancelled}
        onChange={(cancelled) => {
          update({ cancelled });
          if (cancelled) resetTransfer();
        }}
      >
        取消本堂課
      </Check>

      <fieldset disabled={draft.cancelled} className={`${panel} space-y-3`}>
        <legend className="px-1.5 text-sm font-medium">出席紀錄</legend>
        <details
          className="rounded-lg border border-border px-3 py-2"
          open={!value || originalRoster.length === 0 ? true : undefined}
        >
          <summary className="cursor-pointer py-1 text-sm text-foreground">
            編輯學生名單{" "}
            <span className="text-xs text-text-muted">
              · {roster.length} 人
            </span>
          </summary>
          <div className="pt-2">
            <StudentPicker
              people={data.students}
              selected={roster}
              retained={originalRoster}
              onChange={(students) => {
                setRoster(students);
                resetTransfer();
              }}
            />
          </div>
        </details>
        {rosterPeople.length > 0 && (
          <>
            <div className="flex items-end gap-2 rounded-lg bg-surface-elevated/65 p-2.5">
              <Select
                label="全班點名"
                options={[
                  { value: "none", label: "選擇出席狀態" },
                  ...statusOptions,
                ]}
                value={bulk}
                onChange={(event) => setBulk(event.target.value)}
              />
              <Button
                type="button"
                variant="secondary"
                disabled={bulk === "none"}
                onClick={() => {
                  update({
                    attendance: {
                      ...draft.attendance,
                      ...Object.fromEntries(
                        roster.map((id) => [id, statusValue(bulk)])
                      ),
                    },
                  });
                  setBulk("none");
                }}
              >
                套用
              </Button>
            </div>
            <ul className="divide-y divide-border">
              {rosterPeople.map((student) => (
                <li
                  key={student.id}
                  className="grid min-w-0 grid-cols-2 items-center gap-2 py-2.5 sm:gap-5"
                >
                  <span className="min-w-0 wrap-anywhere text-sm">
                    {student.name}
                    {student.grade && (
                      <span className="text-xs text-text-muted">
                        {" "}
                        {student.grade}
                      </span>
                    )}
                  </span>
                  {studentId === student.id ? (
                    <span className="text-sm text-text-muted">單次調班</span>
                  ) : (
                    <Select
                      aria-label={`${studentLabel(student)}的出席狀態`}
                      options={statusOptions}
                      value={attendance[student.id] ?? ""}
                      onChange={(event) =>
                        update({
                          attendance: {
                            ...draft.attendance,
                            [student.id]: statusValue(event.target.value),
                          },
                        })
                      }
                    />
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        {problem && !draft.cancelled && (
          <p className="text-sm text-amber-300">{problem}</p>
        )}
      </fieldset>

      {canTransfer && dayLessons.length > 0 && (
        <fieldset className={`${panel} space-y-3`}>
          <legend className="px-1.5 text-sm font-medium">單次調班</legend>
          <div className={fieldGrid}>
            <Select
              label="調班學生"
              options={[
                { value: "", label: "沒有調班" },
                ...rosterPeople.map((student) => ({
                  value: student.id,
                  label: studentLabel(student),
                })),
              ]}
              value={studentId}
              onChange={(event) => {
                setStudentId(event.target.value);
                setDestinationId("");
              }}
            />
            {studentId && (
              <Select
                label="調往課堂"
                required
                placeholder={
                  destinations.length ? "選擇同日課堂" : "當日沒有可調往的課堂"
                }
                options={destinations.map((lesson) => ({
                  value: lesson.id,
                  label: `${lessonTime(lesson)} ${lesson.subject} · ${teacherName(data, actualTeacher(lesson))}`,
                }))}
                value={destination?.id ?? ""}
                onChange={(event) => setDestinationId(event.target.value)}
              />
            )}
          </div>
          {studentId && (
            <p className="text-xs leading-relaxed text-text-muted">
              儲存後，學生會從本堂移除，調往課堂的出席狀態會設為待記錄。系統會在兩堂加入調班備註。
            </p>
          )}
        </fieldset>
      )}

      <Notes
        value={displayLessonNotes(draft.notes ?? "", data)}
        onChange={(notes) => update({ notes })}
      />
      <p
        className="rounded-lg border border-border bg-background/35 px-3 py-2.5 text-sm"
        aria-live="polite"
      >
        <span className="text-text-muted">本堂教學時數</span>{" "}
        <strong>
          {problem && !draft.cancelled
            ? "請核對出席紀錄"
            : credited === null
              ? "待記錄"
              : `${credited} 小時`}
        </strong>
      </p>
    </EditorForm>
  );
}
