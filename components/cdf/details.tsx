import { useEffect, useRef, useState } from "react";
import { CalendarCheck, Pencil, X } from "lucide-react";
import { closureStatus, hours, lessons } from "@/lib/cdf/engine";
import { holidayName } from "@/lib/cdf/holidays";
import type { Data, Lesson, Student } from "@/lib/cdf/types";
import { StudentRollCall, type RollCallActions } from "./student-roll-call";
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
  | { kind: "day"; date: string; teacherId?: string };

type AttendanceActions = {
  revision: string;
  onSave: AttendanceSave;
  onLesson: (lesson: Lesson) => void;
};

export function DetailDialog({
  data,
  target,
  onClose,
  onEdit,
  attendance,
  rollCall,
}: {
  data: Data;
  target: DetailTarget;
  onClose: () => void;
  onEdit?: (target: EditTarget) => void;
  attendance?: AttendanceActions;
  rollCall?: RollCallActions;
}) {
  const [saving, setSaving] = useState(false);
  const [byClass, setByClass] = useState(false);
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
        if (!saving) onClose();
      }}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-xl border border-border bg-surface p-0 text-foreground shadow-xl backdrop:bg-black/75"
    >
      <div className="sticky top-0 z-10 flex min-h-14 items-start justify-between gap-4 border-b border-border bg-surface px-4 py-3">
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
          disabled={saving}
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="grid gap-3 p-4">
        {target.kind === "day" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm text-text-muted">
                <span className="sr-only">點名日期</span>
                <input
                  type="date"
                  disabled={saving}
                  className={fieldClass}
                  value={date}
                  onChange={(event) => {
                    if (isDate(event.target.value)) setDate(event.target.value);
                  }}
                />
              </label>
              {rollCall && (
                <div
                  role="group"
                  aria-label="點名方式"
                  className="flex gap-1 rounded-lg bg-background p-1"
                >
                  {["按學生", "按課堂"].map((label, index) => (
                    <button
                      key={label}
                      type="button"
                      disabled={saving}
                      aria-pressed={byClass === Boolean(index)}
                      className="min-h-9 rounded-md px-2 text-sm text-text-muted aria-pressed:bg-violet-950 aria-pressed:text-violet-200"
                      onClick={() => setByClass(Boolean(index))}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {target.teacherId && onEdit && (
              <p className="text-sm text-text-muted">
                教師 · {teacherName(data, target.teacherId)}
              </p>
            )}
            {rollCall && !byClass ? (
              <StudentRollCall
                key={date}
                data={data}
                date={date}
                teacherId={attendance ? data.teachers[0]?.id : target.teacherId}
                actions={rollCall}
                onSaving={setSaving}
              />
            ) : (
              <DayLessons
                data={data}
                date={date}
                teacherId={target.teacherId}
                onEdit={onEdit}
                attendance={attendance}
              />
            )}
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
              attendanceOnly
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
  teacherId,
  data,
  date,
  onEdit,
  attendance,
}: {
  data: Data;
  date: string;
  teacherId?: string;
  onEdit?: (target: EditTarget) => void;
  attendance?: AttendanceActions;
}) {
  const scope = attendance ? data.teachers[0]?.id : teacherId;
  const records = lessons(data, date, date).filter(
    (lesson) => !scope || actualTeacher(lesson) === scope
  );
  if (!records.length) {
    const holiday = holidayName(date);
    return (
      <Empty>{holiday ? `${holiday}，固定課堂停課。` : "這天沒有課堂。"}</Empty>
    );
  }
  const hasPending = (lesson: Lesson) =>
    !lesson.cancelled &&
    !closureStatus(lesson) &&
    Object.values(lesson.attendance).some((mark) => mark === null);
  records.sort((a, b) => Number(hasPending(b)) - Number(hasPending(a)));
  return records.map((lesson) => (
    <LessonDetail
      key={lesson.id}
      attendanceOnly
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
  attendanceOnly,
  student,
  onEdit,
  attendance,
}: {
  data: Data;
  lesson: Lesson;
  item?: AttendanceItem;
  attendanceOnly?: boolean;
  student?: Student;
  onEdit?: (target: EditTarget) => void;
  attendance?: AttendanceActions;
}) {
  const closure = closureStatus(lesson);
  const holiday = holidayName(lesson.date);
  const marking =
    attendance && !item?.historical && canRecordAttendance(data, lesson)
      ? attendance
      : undefined;
  const marks =
    student && item
      ? [[student.id, item.status] as const]
      : Object.entries(lesson.attendance).map(
          ([id, mark]) =>
            [
              id,
              lesson.cancelled ? "已取消" : (mark ?? closure ?? null),
            ] as const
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
  const amount = item || lesson.cancelled ? null : hours(lesson);
  const recordAttendance = attendanceOnly && !lesson.cancelled;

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
        {amount !== null && (
          <>
            <dt className="text-text-muted">教學時數</dt>
            <dd>{formatNumber(amount)} 小時</dd>
          </>
        )}
      </dl>
      {lesson.cancelled && <StatusTag status="已取消" />}
      {!lesson.cancelled && closure && (
        <p className="flex items-center gap-2 text-xs text-text-muted">
          <StatusTag status={closure} />
          {holiday}
        </p>
      )}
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
        <button
          type="button"
          className={primaryClass}
          onClick={() =>
            onEdit({
              kind: recordAttendance ? "attendance" : "lesson",
              value: lesson,
            })
          }
        >
          {recordAttendance ? (
            <CalendarCheck size={14} aria-hidden="true" />
          ) : (
            <Pencil size={14} aria-hidden="true" />
          )}
          {recordAttendance ? "記錄出席" : "編輯課堂"}
        </button>
      )}
    </section>
  );
}
