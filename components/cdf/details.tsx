"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarCheck, Pencil, X } from "lucide-react";
import { hours, lessons } from "@/lib/cdf/engine";
import type { Data, Lesson, Student } from "@/lib/cdf/types";
import {
  actionClass,
  Empty,
  fieldClass,
  primaryClass,
  StatusTag,
} from "./controls";
import type { EditTarget } from "./edit/CdfEditor";
import {
  actualTeacher,
  attendanceTeacher,
  displayDate,
  formatNumber,
  isDate,
  isSubstitute,
  lessonTime,
  recurringSlot,
  type AttendanceItem,
} from "./view-data";

export type DetailTarget =
  | { kind: "lesson"; lesson: Lesson }
  | { kind: "cell"; student: Student; date: string; items: AttendanceItem[] }
  | { kind: "day"; date: string };

function personName(people: { id: string; name: string }[], id: string | null) {
  return id
    ? (people.find((person) => person.id === id)?.name ?? id)
    : "未分配";
}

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
  const statuses = Object.values(lesson.attendance);
  const teacherAbsent =
    statuses.length > 0 && statuses.every((status) => status === "老師請假");
  const teacher = personName(
    data.teachers,
    teacherAbsent ? lesson.scheduled_teacher : actualTeacher(lesson)
  );
  const students = Object.keys(lesson.attendance)
    .map((id) => personName(data.students, id))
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
}: {
  data: Data;
  target: DetailTarget;
  onClose: () => void;
  onEdit?: (target: EditTarget) => void;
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
            <DayLessons data={data} date={date} onEdit={onEdit} />
          </>
        )}
        {target.kind === "lesson" && (
          <LessonDetail data={data} lesson={target.lesson} onEdit={onEdit} />
        )}
        {target.kind === "cell" &&
          target.items.map((item, index) =>
            item.lesson ? (
              <LessonDetail
                key={item.lesson.id}
                data={data}
                lesson={item.lesson}
                item={item}
                student={target.student}
                onEdit={onEdit}
              />
            ) : (
              <section
                key={index}
                className="space-y-2 rounded-lg border border-border p-3"
              >
                <h3 className="font-medium">舊紀錄（按日）</h3>
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <StatusTag status={item.status} />
                  {attendanceTeacher(item, (id) =>
                    personName(data.teachers, id)
                  )}
                </p>
                <p className="text-sm text-text-muted">
                  這筆舊紀錄只按日期登記，未指定課堂，不會另計教學時數。
                </p>
              </section>
            )
          )}
      </div>
    </dialog>
  );
}

function DayLessons({
  data,
  date,
  onEdit,
}: {
  data: Data;
  date: string;
  onEdit?: (target: EditTarget) => void;
}) {
  const records = lessons(data, date, date);
  if (!records.length) return <Empty>這天沒有課堂。</Empty>;
  return records.map((lesson) => (
    <LessonDetail key={lesson.id} data={data} lesson={lesson} onEdit={onEdit} />
  ));
}

function LessonDetail({
  data,
  lesson,
  item,
  student,
  onEdit,
}: {
  data: Data;
  lesson: Lesson;
  item?: AttendanceItem;
  student?: Student;
  onEdit?: (target: EditTarget) => void;
}) {
  const marks =
    student && item
      ? [[student.id, item.status] as const]
      : Object.entries(lesson.attendance).map(
          ([id, mark]) => [id, lesson.cancelled ? "已取消" : mark] as const
        );
  const teacherMissed =
    marks.length > 0 && marks.every(([, mark]) => mark === "老師請假");
  const substitute =
    !teacherMissed && item?.status !== "未核實" && isSubstitute(lesson);
  const scheduled = personName(data.teachers, lesson.scheduled_teacher);
  const teacher = item
    ? attendanceTeacher(item, (id) => personName(data.teachers, id))
    : teacherMissed
      ? scheduled
      : personName(data.teachers, actualTeacher(lesson));
  const amount =
    item &&
    (item.historical || item.status === "待記錄" || item.status === "未核實")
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
          {substitute ? `（代課，原定 ${scheduled}）` : ""}
        </dd>
        <dt className="text-text-muted">課堂編號</dt>
        <dd className="font-mono">{lesson.class_id}</dd>
        {!lesson.cancelled && amount !== null && (
          <>
            <dt className="text-text-muted">教學時數</dt>
            <dd>{formatNumber(amount)} 小時</dd>
          </>
        )}
      </dl>
      {lesson.cancelled && <StatusTag status="已取消" />}
      {marks.length > 0 && (
        <ul className="grid gap-1.5 border-t border-border pt-2">
          {marks.map(([id, status]) => (
            <li key={id} className="flex flex-wrap items-center gap-2 text-sm">
              {personName(data.students, id)} <StatusTag status={status} />
            </li>
          ))}
        </ul>
      )}
      {item?.historical && (
        <p className="text-sm text-text-muted">
          系統根據舊紀錄中的請假教師配對了這堂課。
        </p>
      )}
      {lesson.notes && (
        <p className="whitespace-pre-wrap break-words text-sm text-text-muted">
          {lesson.notes}
        </p>
      )}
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
