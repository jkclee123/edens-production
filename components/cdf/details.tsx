"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarCheck, Pencil, X } from "lucide-react";
import { hours, lessons } from "@/lib/cdf/engine";
import type { Data, Lesson, Student } from "@/lib/cdf/types";
import { AttendanceForm, type AttendanceSave } from "./attendance-form";
import {
  actionClass,
  Empty,
  fieldClass,
  primaryClass,
  StatusTag,
} from "./controls";
import type { EditTarget } from "./edit/CdfEditor";
import { canRecordAttendance } from "./workspace-data";
import {
  actualTeacher,
  attendanceTeacher,
  displayDate,
  displayLessonNotes,
  formatNumber,
  isDate,
  isSubstitute,
  lessonTime,
  recurringSlot,
  scheduleTeacher,
  studentName,
  teacherName,
  type AttendanceItem,
} from "./view-data";

export type DetailTarget =
  | { kind: "lesson"; lesson: Lesson }
  | {
      kind: "cell";
      student: Student;
      date: string;
      items: AttendanceItem[];
      lessonId?: string;
    }
  | { kind: "day"; date: string };

type AttendanceActions = {
  revision: string;
  onSave: AttendanceSave;
  onLesson: (lesson: Lesson) => void;
};

export function LessonButton({
  data,
  lesson,
  onClick,
  color = "border-l-violet-400",
}: {
  data: Data;
  lesson: Lesson;
  onClick: () => void;
  color?: string;
}) {
  const { teacherId, teacherAbsent } = scheduleTeacher(lesson);
  const teacher = teacherName(data, teacherId);
  const students = Object.keys(lesson.attendance)
    .map((id) => studentName(data, id))
    .join("、");
  return (
    <button
      type="button"
      onClick={onClick}
      className={`grid w-full gap-1 rounded-lg border border-l-2 border-border ${color} bg-surface-elevated/70 px-2.5 py-2 text-start transition-colors hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-accent`}
    >
      <time className="font-mono text-xs text-text-muted">
        {lessonTime(lesson)}
      </time>
      <strong className="text-sm leading-snug break-words">
        {lesson.subject}
      </strong>
      <span className="text-xs text-text-muted break-words">
        {teacher}
        {!teacherAbsent && isSubstitute(lesson) ? "（代課）" : ""}
      </span>
      {students && (
        <span className="text-xs text-text-muted break-words">{students}</span>
      )}
      {lesson.cancelled && (
        <span>
          <StatusTag status="已取消" />
        </span>
      )}
      {!lesson.cancelled && teacherAbsent && (
        <span>
          <StatusTag status="老師請假" />
        </span>
      )}
    </button>
  );
}

export function DetailDialog({
  data,
  target,
  onClose,
  onEdit,
  attendance,
}: {
  data: Data;
  target: DetailTarget;
  onClose: () => void;
  onEdit?: (target: EditTarget) => void;
  attendance?: AttendanceActions;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [date, setDate] = useState(
    target.kind === "lesson" ? target.lesson.date : target.date
  );
  const title =
    target.kind === "lesson"
      ? "課堂詳情"
      : target.kind === "cell"
        ? `${target.student.name}的出席紀錄`
        : "點名";
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="cdf-detail-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl border border-border bg-surface p-0 text-foreground shadow-xl backdrop:bg-black/75"
    >
      <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-border bg-surface px-4 py-3">
        <div>
          <h2 id="cdf-detail-title" className="text-lg font-semibold">
            {title}
          </h2>
          {target.kind !== "day" && (
            <time dateTime={date} className="text-sm text-text-muted">
              {displayDate(date, true)}
            </time>
          )}
        </div>
        <button
          type="button"
          className={`${actionClass} min-h-8 px-2`}
          aria-label="關閉詳情"
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="grid gap-3 p-4">
        {target.kind === "day" && (
          <>
            <label className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
              點名日期
              <input
                type="date"
                className={fieldClass}
                value={date}
                onChange={(event) => {
                  if (isDate(event.target.value)) setDate(event.target.value);
                }}
              />
            </label>
            <DayLessons
              data={data}
              date={date}
              onEdit={onEdit}
              attendance={attendance}
            />
          </>
        )}
        {target.kind === "lesson" && (
          <LessonDetail
            data={data}
            lesson={target.lesson}
            onEdit={onEdit}
            attendance={attendance}
          />
        )}
        {target.kind === "cell" &&
          target.items.map((item) => (
            <LessonDetail
              key={item.lesson.id}
              data={data}
              lesson={item.lesson}
              item={item}
              student={target.student}
              onEdit={onEdit}
              attendance={attendance}
            />
          ))}
      </div>
    </dialog>
  );
}

function DayLessons({
  data,
  date,
  onEdit,
  attendance,
}: {
  data: Data;
  date: string;
  onEdit?: (target: EditTarget) => void;
  attendance?: AttendanceActions;
}) {
  const records = lessons(data, date, date).filter(
    (lesson) => !attendance || actualTeacher(lesson) === data.teachers[0]?.id
  );
  if (!records.length) return <Empty>這天沒有課堂。</Empty>;
  return records.map((lesson) => (
    <LessonDetail
      key={lesson.id}
      data={data}
      lesson={lesson}
      onEdit={onEdit}
      attendance={attendance}
    />
  ));
}

function LessonDetail({
  data,
  lesson,
  item,
  student,
  onEdit,
  attendance,
}: {
  data: Data;
  lesson: Lesson;
  item?: AttendanceItem;
  student?: Student;
  onEdit?: (target: EditTarget) => void;
  attendance?: AttendanceActions;
}) {
  const marking =
    attendance && !item?.historical && canRecordAttendance(data, lesson)
      ? attendance
      : undefined;
  const marks =
    student && item
      ? [[student.id, item.status] as const]
      : Object.entries(lesson.attendance).map(
          ([id, mark]) => [id, lesson.cancelled ? "已取消" : mark] as const
        );
  const teacherMissed =
    marks.length > 0 && marks.every(([, mark]) => mark === "老師請假");
  const substitute = !teacherMissed && isSubstitute(lesson);
  const scheduled = teacherName(data, lesson.scheduled_teacher);
  const teacher = item
    ? attendanceTeacher(item, (id) => teacherName(data, id))
    : teacherMissed
      ? scheduled
      : teacherName(data, actualTeacher(lesson));
  const amount =
    item && (item.historical || item.status === "待記錄")
      ? null
      : hours(lesson);
  const slot = recurringSlot(data, lesson);

  return (
    <section className="space-y-2 rounded-lg border border-border p-3">
      <h3 className="font-medium">
        {lesson.subject}{" "}
        <span className="ml-1 font-mono text-xs font-normal text-text-muted">
          {lessonTime(lesson)}
        </span>
      </h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-text-muted">教師</dt>
        <dd>
          {teacher}
          {substitute &&
            (lesson.isSubstitute ? "（代課）" : `（代課，原定 ${scheduled}）`)}
        </dd>
        {!lesson.cancelled && amount !== null && (
          <>
            <dt className="text-text-muted">教學時數</dt>
            <dd>{formatNumber(amount)} 小時</dd>
          </>
        )}
      </dl>
      {lesson.cancelled && <StatusTag status="已取消" />}
      {marks.length > 0 && (!marking || item) && (
        <ul className="grid gap-1.5 border-t border-border pt-2">
          {marks.map(([id, status]) => (
            <li key={id} className="flex flex-wrap items-center gap-2 text-sm">
              {studentName(data, id)} <StatusTag status={status} />
            </li>
          ))}
        </ul>
      )}
      {item?.historical && (
        <p className="text-sm text-text-muted">此課堂按請假教師自動配對。</p>
      )}
      {lesson.notes && (
        <p className="whitespace-pre-wrap break-words text-sm text-text-muted">
          {displayLessonNotes(lesson.notes, data)}
        </p>
      )}
      {marking &&
        (item ? (
          <button
            type="button"
            className={primaryClass}
            onClick={() => marking.onLesson(lesson)}
          >
            <CalendarCheck size={14} aria-hidden="true" /> 點名
          </button>
        ) : (
          <AttendanceForm
            key={JSON.stringify([
              lesson.id,
              Object.keys(lesson.attendance).sort(),
              substitute,
            ])}
            data={data}
            lesson={lesson}
            revision={marking.revision}
            onSave={marking.onSave}
          />
        ))}
      {onEdit && (
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            className={primaryClass}
            onClick={() => onEdit({ kind: "lesson", value: lesson })}
          >
            {lesson.planned ? (
              <CalendarCheck size={14} aria-hidden="true" />
            ) : (
              <Pencil size={14} aria-hidden="true" />
            )}
            {lesson.planned ? "記錄出席" : "編輯課堂"}
          </button>
          {slot && (
            <button
              type="button"
              className={actionClass}
              onClick={() =>
                onEdit({ kind: "slot", date: lesson.date, value: slot })
              }
            >
              <Pencil size={14} aria-hidden="true" /> 編輯固定課堂
            </button>
          )}
        </div>
      )}
    </section>
  );
}
