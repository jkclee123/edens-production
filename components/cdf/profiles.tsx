"use client";

import Link from "next/link";
import { Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { lessons, totals } from "@/lib/cdf/engine";
import type { Data, Lesson, Student, Teacher } from "@/lib/cdf/types";
import { type DetailTarget } from "./details";
import type { EditTarget } from "./edit/CdfEditor";
import {
  actionClass,
  Empty,
  linkButtonClass,
  panelClass,
  PeriodControl,
  primaryClass,
  RosterPicker,
  SearchField,
  StatusTag,
  toolbarClass,
} from "./controls";
import {
  attendanceIndex,
  attendanceTeacher,
  creditedLessons,
  displayDate,
  displayMonth,
  formatNumber,
  isSubstitute,
  lessonTime,
  matches,
  monthDates,
  orderedTeachers,
  slotDays,
  studentName,
  teacherName,
  weekdays,
} from "./view-data";

type Person = Student | Teacher;

function isStudent(person: Person): person is Student {
  return "grade" in person;
}

function profileDetails(person: Person) {
  return [isStudent(person) && person.grade, !person.active && "停用"]
    .filter(Boolean)
    .join(" · ");
}

export function ProfilesPage({
  data,
  kind,
  personId,
  month,
  today,
  canEdit,
  onMonth,
  onEdit,
  onDetail,
}: {
  data: Data;
  kind: "students" | "teachers";
  personId?: string;
  month: string;
  today: string;
  canEdit: boolean;
  onMonth: (month: string) => void;
  onEdit: (target: EditTarget) => void;
  onDetail: (target: DetailTarget) => void;
}) {
  const students = kind === "students";
  const [search, setSearch] = useState("");
  const [all, setAll] = useState(
    () =>
      students &&
      data.students.some(
        (student) => student.id === personId && !student.active
      )
  );
  const label = students ? "學生" : "教師";
  const directory: Person[] = students
    ? data.students.filter((student) => student.active || all)
    : orderedTeachers(data);
  const results = directory.filter((person) =>
    matches(person, students || canEdit ? search : "")
  );
  const person =
    personId === undefined
      ? results[0]
      : results.find((item) => item.id === personId);
  const details = person ? profileDetails(person) : "";
  const recurring = person
    ? data.timetable
        .filter((slot) =>
          students
            ? slot.students.includes(person.id)
            : slot.teacher === person.id
        )
        .sort(
          (a, b) =>
            slotDays.indexOf(a.day) - slotDays.indexOf(b.day) ||
            a.start.localeCompare(b.start) ||
            a.from.localeCompare(b.from)
        )
    : [];

  return (
    <div className="grid min-w-0 items-start gap-4 md:grid-cols-[minmax(13rem,19rem)_minmax(0,1fr)]">
      <section aria-label={`${label}名單`} className={panelClass}>
        {(students || canEdit) && (
          <div className={toolbarClass}>
            <SearchField
              label={`搜尋${label}`}
              value={search}
              onChange={setSearch}
            />
            {canEdit && (
              <button
                type="button"
                className={primaryClass}
                onClick={() =>
                  onEdit(students ? { kind: "student" } : { kind: "teacher" })
                }
              >
                <Plus size={15} aria-hidden="true" />
                新增{label}
              </button>
            )}
            {students && <RosterPicker data={data} all={all} onChange={setAll} />}
          </div>
        )}
        {results.length ? (
          <ul className="flex max-h-36 flex-wrap content-start gap-1 overflow-auto p-2 md:block md:max-h-[65dvh] md:space-y-1">
            {results.map((item) => {
              const details = profileDetails(item);
              return (
                <li key={item.id} className="min-w-0">
                  <Link
                    href={`/cdf/${kind}/${encodeURIComponent(item.id)}`}
                    scroll={false}
                    aria-current={item.id === person?.id ? "true" : undefined}
                    className={`flex flex-wrap items-baseline justify-between gap-x-2 rounded-lg border px-2.5 py-2 text-sm hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-accent
                      ${item.id === person?.id ? "border-violet-700 bg-violet-950/50 text-violet-100" : "border-transparent text-text-muted"}`}
                  >
                    <span className="font-medium text-foreground">
                      {item.name}
                    </span>
                    {details && <span className="text-xs">{details}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>沒有符合條件的結果。</Empty>
        )}
      </section>
      {person ? (
        <article className={panelClass}>
          <header className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-4 sm:px-5">
            <span
              aria-hidden="true"
              className="grid size-10 shrink-0 place-items-center rounded-xl bg-violet-950 font-semibold text-violet-200"
            >
              {[...person.name][0]}
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="break-words text-lg font-semibold">
                {person.name}
              </h2>
              {details && <p className="text-xs text-text-muted">{details}</p>}
            </div>
            {canEdit && (
              <button
                type="button"
                className={actionClass}
                onClick={() =>
                  onEdit(
                    isStudent(person)
                      ? { kind: "student", value: person }
                      : { kind: "teacher", value: person }
                  )
                }
              >
                <Pencil size={14} aria-hidden="true" /> 編輯{label}
              </button>
            )}
          </header>
          <section className="space-y-3 border-b border-border px-4 py-4 sm:px-5">
            <h3 className="text-sm font-semibold">固定課表</h3>
            {recurring.length ? (
              <ul className="divide-y divide-border">
                {recurring.map((slot) => (
                  <li
                    key={`${slot.class_id}/${slot.from}`}
                    className="flex flex-wrap items-start gap-x-4 gap-y-1 py-2.5 text-sm"
                  >
                    <span className="shrink-0 text-text-muted">
                      星期{weekdays[slotDays.indexOf(slot.day)]}{" "}
                      <span className="font-mono text-xs">
                        {lessonTime(slot)}
                      </span>
                    </span>
                    <div className="min-w-28 flex-1">
                      <strong className="break-words font-medium">
                        {slot.subject}
                      </strong>
                      <p className="break-words text-text-muted">
                        {students
                          ? teacherName(data, slot.teacher)
                          : slot.students
                              .map((id) => studentName(data, id))
                              .join("、")}
                      </p>
                      <p className="text-xs text-text-muted">
                        {displayDate(slot.from, true)}起
                        {slot.until ? `至${displayDate(slot.until, true)}` : ""}
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        className={linkButtonClass}
                        onClick={() =>
                          onEdit({
                            kind: "slot",
                            date:
                              slot.from > today
                                ? slot.from
                                : slot.until && slot.until < today
                                  ? slot.until
                                  : today,
                            value: slot,
                          })
                        }
                      >
                        編輯
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-text-muted">沒有固定課堂。</p>
            )}
          </section>
          <section className="space-y-3 px-4 py-4 sm:px-5">
            <h3 className="text-sm font-semibold">{displayMonth(month)}紀錄</h3>
            <PeriodControl value={month} today={today} onChange={onMonth} />
            {isStudent(person) ? (
              <StudentHistory
                data={data}
                student={person}
                month={month}
                onDetail={onDetail}
              />
            ) : (
              <TeacherHistory
                data={data}
                teacher={person}
                month={month}
                onDetail={onDetail}
              />
            )}
          </section>
        </article>
      ) : personId !== undefined ? (
        <div className={panelClass}>
          <Empty>名單中沒有顯示這位{label}。</Empty>
        </div>
      ) : null}
    </div>
  );
}

const historyRow =
  "flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2.5 text-sm";
const historyDate = "min-w-12 shrink-0 text-text-muted";

function StudentHistory({
  data,
  student,
  month,
  onDetail,
}: {
  data: Data;
  student: Student;
  month: string;
  onDetail: (target: DetailTarget) => void;
}) {
  const records = useMemo(() => {
    const dates = monthDates(month);
    const history = attendanceIndex(
      data,
      dates,
      lessons(data, dates[0], dates[dates.length - 1])
    ).get(student.id);
    return dates
      .reverse()
      .flatMap((date) =>
        (history?.get(date) ?? []).map((item) => ({ date, item }))
      );
  }, [data, month, student.id]);
  if (!records.length)
    return <p className="text-sm text-text-muted">本月尚無出席紀錄。</p>;
  return (
    <ul className="divide-y divide-border">
      {records.map(({ date, item }) => {
        const teacher = attendanceTeacher(item, (id) => teacherName(data, id));
        return (
          <li key={item.lesson.id} className={historyRow}>
            <time className={historyDate} dateTime={date}>
              {displayDate(date)}
            </time>
            <button
              type="button"
              className={linkButtonClass}
              onClick={() =>
                onDetail({
                  kind: "cell",
                  student,
                  date,
                  items: [item],
                  lessonId: item.lesson.id,
                })
              }
            >
              {item.lesson.subject}{" "}
              <span className="font-mono text-xs font-normal">
                {lessonTime(item.lesson)}
              </span>
            </button>
            <span className="inline-flex flex-wrap items-center gap-1.5 text-xs text-text-muted">
              <StatusTag status={item.status} /> {teacher}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function TeacherHistory({
  data,
  teacher,
  month,
  onDetail,
}: {
  data: Data;
  teacher: Teacher;
  month: string;
  onDetail: (target: DetailTarget) => void;
}) {
  const teacherTotals = totals(data, month).filter(
    (row) => row.teacher_id === teacher.id
  );
  const subtotal = teacherTotals.reduce((sum, row) => sum + row.hours, 0);
  const rows: { date: string; historicalHours?: number; lesson?: Lesson }[] =
    teacherTotals
      .filter((row) => row.source === "historical" && row.hours > 0)
      .map((row) => ({ date: row.date, historicalHours: row.hours }));
  for (const lesson of creditedLessons(data, month, teacher.id)) {
    rows.push({ date: lesson.date, lesson });
  }
  rows.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.lesson?.start ?? "").localeCompare(b.lesson?.start ?? "")
  );
  return (
    <>
      <p className="text-sm text-text-muted">
        本月合計{" "}
        <strong className="text-foreground">
          {formatNumber(subtotal)} 小時
        </strong>
      </p>
      {rows.length ? (
        <ol className="divide-y divide-border">
          {rows.map(({ date, historicalHours, lesson }, index) => (
            <li key={lesson?.id ?? date} className={historyRow}>
              <span
                className="min-w-[3ch] text-end tabular-nums text-text-muted"
                aria-hidden="true"
              >
                {index + 1}.
              </span>
              <time className={historyDate} dateTime={date}>
                {displayDate(date)}
              </time>
              {lesson ? (
                <button
                  type="button"
                  className={linkButtonClass}
                  onClick={() => onDetail({ kind: "lesson", lesson })}
                >
                  {Object.keys(lesson.attendance)
                    .map((id) => studentName(data, id))
                    .join("、")}{" "}
                  <span className="font-mono text-xs font-normal">
                    {lessonTime(lesson)}
                  </span>
                </button>
              ) : (
                <span>
                  歷史教學時數
                  {historicalHours !== undefined && historicalHours !== 1
                    ? ` ${formatNumber(historicalHours)} 小時`
                    : ""}
                </span>
              )}
              {lesson && isSubstitute(lesson) && (
                <span className="text-text-muted">（代課）</span>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-text-muted">這個月沒有已計時的課堂。</p>
      )}
    </>
  );
}
