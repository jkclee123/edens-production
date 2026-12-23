"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Input, Select } from "@/components/ui";
import { hours, lessons, today } from "@/lib/cdf/engine";
import type { Data, Lesson, Status, Student } from "@/lib/cdf/types";
import {
  actualTeacher,
  displayDate,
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

const disclosure =
  "cursor-pointer rounded-lg focus-visible:outline-2 focus-visible:outline-accent";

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
  attendanceOnly,
}: {
  data: Data;
  date?: string;
  state: SaveState;
} & (
  | { attendanceOnly: true; value: Lesson }
  | { attendanceOnly?: false; value?: Lesson }
)) {
  const attendanceHeading = useId();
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
  const [studentId, setStudentId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const attendance = Object.fromEntries(
    roster.map((id) => [id, draft.attendance[id] ?? null])
  );
  const sameRoster =
    roster.length === originalRoster.length &&
    originalRoster.every((id) => roster.includes(id));
  const canTransfer = Boolean(
    !attendanceOnly &&
    value &&
    !value.cancelled &&
    !draft.cancelled &&
    sameRoster &&
    roster.length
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
  const showRosterFirst = !value || originalRoster.length === 0;
  const showTransfer = canTransfer && dayLessons.length > 0;
  const teacher = teacherName(data, substitute || draft.scheduled_teacher);

  function update(fields: Partial<LessonDraft>) {
    setDraft((previous) => ({ ...previous, ...fields }));
  }

  function resetTransfer() {
    setStudentId("");
    setDestinationId("");
  }

  const lessonFields = (
    <div className={fieldGrid}>
      {!value && (
        <Input
          label="上課日期"
          type="date"
          min={earliestDate}
          required
          value={draft.date}
          onChange={(event) => update({ date: event.target.value })}
        />
      )}
      <div className={value ? "sm:col-span-2" : undefined}>
        <Input
          label="科目／課堂名稱"
          required
          value={draft.subject}
          onChange={(event) => update({ subject: event.target.value })}
        />
      </div>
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
  );
  const rosterEditor = (
    <details className="open:basis-full" open={showRosterFirst || undefined}>
      <summary className={`${disclosure} py-2 text-sm text-foreground`}>
        編輯學生名單{" "}
        <span className="text-xs text-text-muted">
          · {roster.length} 人{value && !sameRoster && " · 已修改"}
        </span>
      </summary>
      <StudentPicker
        people={data.students}
        selected={roster}
        retained={originalRoster}
        onChange={(students) => {
          setRoster(students);
          resetTransfer();
        }}
      />
    </details>
  );

  return (
    <EditorForm
      state={state}
      disabled={Boolean(studentId && !transfer)}
      build={() => {
        if (attendanceOnly) {
          if (problem) throw new Error(problem);
          return { kind: "lesson", value: { ...value, attendance } };
        }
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
      {attendanceOnly ? null : value ? (
        <details
          className="group min-w-0 rounded-xl border border-border bg-surface-elevated/50"
          onInvalid={(event) => {
            event.currentTarget.open = true;
          }}
        >
          <summary
            className={`${disclosure} flex list-none items-center justify-between gap-3 px-3 py-3 sm:px-4 [&::-webkit-details-marker]:hidden`}
          >
            <span className="grid min-w-0 gap-1">
              <strong className="wrap-anywhere text-base">
                {draft.subject.trim() || "未命名課堂"}
              </strong>
              <span className="flex flex-wrap gap-x-2 text-sm text-text-muted">
                <time dateTime={draft.date}>
                  {displayDate(draft.date, true)}
                </time>
                <span>{lessonTime(draft)}</span>
                <span className="min-w-0 wrap-anywhere">
                  {teacher}
                  {substitute && "（代課）"}
                </span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-xs text-text-muted">
              編輯課堂資料
              <ChevronDown
                aria-hidden="true"
                size={14}
                className="group-open:rotate-180"
              />
            </span>
          </summary>
          <div className="border-t border-border p-3 sm:p-4">
            {lessonFields}
          </div>
        </details>
      ) : (
        lessonFields
      )}

      <fieldset
        disabled={draft.cancelled}
        aria-labelledby={attendanceHeading}
        className={`${panel} space-y-2`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={attendanceHeading} className="text-sm font-medium">
            出席紀錄
          </h3>
          {rosterPeople.length > 0 && !draft.cancelled && (
            <div className="w-36">
              <Select
                aria-label="全班點名"
                options={[
                  { value: "none", label: "全班標記為…" },
                  ...statusOptions,
                ]}
                value="none"
                onChange={(event) => {
                  if (event.target.value === "none") return;
                  const status = statusValue(event.target.value);
                  setDraft((previous) => ({
                    ...previous,
                    attendance: {
                      ...previous.attendance,
                      ...Object.fromEntries(roster.map((id) => [id, status])),
                    },
                  }));
                }}
              />
            </div>
          )}
        </div>
        {draft.cancelled ? (
          <p className="text-sm text-amber-300">
            本堂課已取消，出席紀錄已停用。
          </p>
        ) : (
          showRosterFirst && rosterEditor
        )}
        {rosterPeople.length > 0 && (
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
                  <span className="text-sm text-text-muted">
                    {transfer
                      ? `調往 ${transfer.destination.subject}`
                      : "調班待選課堂"}
                  </span>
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
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border pt-2">
          <div aria-live="polite" className="space-y-1">
            <p className="text-sm text-text-muted">
              本堂教學時數{" "}
              <strong className="font-medium text-foreground">
                {problem && !draft.cancelled
                  ? "待核對"
                  : credited === null
                    ? "待記錄"
                    : `${credited} 小時`}
              </strong>
            </p>
            {problem && !draft.cancelled && (
              <p className="text-sm text-amber-300">{problem}</p>
            )}
          </div>
          {!draft.cancelled && !showRosterFirst && rosterEditor}
        </div>
      </fieldset>

      {!attendanceOnly && (
        <details className="min-w-0 rounded-xl border border-border">
          <summary
            className={`${disclosure} px-3 py-3 text-sm font-medium sm:px-4`}
          >
            更多設定{" "}
            <span className="text-xs font-normal text-text-muted">
              · 取消課堂{showTransfer && "、單次調班"}、備註
              {draft.notes?.trim() && "（已有）"}
            </span>
            {studentId && !transfer && (
              <span className="ml-2 text-xs text-amber-300">
                請選擇調往課堂
              </span>
            )}
          </summary>
          <div className="space-y-3 border-t border-border p-3 sm:p-4">
            <Check
              checked={draft.cancelled}
              onChange={(cancelled) => {
                update({ cancelled });
                if (cancelled) resetTransfer();
              }}
            >
              取消本堂課
            </Check>
            {showTransfer && (
              <div className="space-y-2">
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
                        destinations.length
                          ? "選擇同日課堂"
                          : "當日沒有可調往的課堂"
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
              </div>
            )}
            <Notes
              value={displayLessonNotes(draft.notes ?? "", data)}
              onChange={(notes) => update({ notes })}
            />
          </div>
        </details>
      )}
    </EditorForm>
  );
}
