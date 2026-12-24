"use client";

import { CalendarCheck } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { totals, week as weekLessons } from "@/lib/cdf/engine";
import { holidayName } from "@/lib/cdf/holidays";
import type { Data, Student } from "@/lib/cdf/types";
import {
  DayColumns,
  Empty,
  PeriodControl,
  ScrollTable,
  SearchField,
  StatusTag,
  TeacherFilter,
  dateTone,
  panelClass,
  primaryClass,
  rowNameClass,
  toolbarClass,
} from "./controls";
import {
  attendanceIndex,
  attendanceTeacher,
  displayDate,
  displayMonth,
  displayWeek,
  formatNumber,
  matches,
  monthDates,
  orderedTeachers,
  scheduleStart,
  weekDates,
  type AttendanceItem,
} from "./view-data";
import type { DetailTarget } from "./details";

type MonthProps = {
  data: Data;
  month: string;
  today: string;
  onMonth: (month: string) => void;
};

const stickyHeader =
  "sticky top-0 left-0 z-20 min-w-32 border-r border-b border-border bg-surface px-3 py-2 text-start font-semibold";
const stickyRow =
  "sticky left-0 z-[5] border-r border-b border-border bg-surface px-3 py-2 text-start align-top font-normal";

export function AttendancePage({
  data,
  week,
  today,
  onWeek,
  onDetail,
  canEdit,
}: {
  data: Data;
  week: string;
  today: string;
  onWeek: (week: string) => void;
  canEdit: boolean;
  onDetail: (target: DetailTarget) => void;
}) {
  const [selectedTeacher, setTeacherId] = useState("");
  const teacherId = canEdit ? selectedTeacher : data.teachers[0]?.id;
  const { days, index } = useMemo(() => {
    const days = weekDates(week);
    return {
      days,
      index: canEdit || teacherId
        ? attendanceIndex(data, days, weekLessons(data, week), {
            teacherId,
            includePending: true,
          })
        : new Map<string, Map<string, AttendanceItem[]>>(),
    };
  }, [data, week, canEdit, teacherId]);
  const { firstFullWeek } = scheduleStart(data.timetable);
  const students = canEdit && !teacherId
    ? data.students
    : data.students.filter((student) => index.has(student.id));
  const dates = days.filter((date) =>
    students.some((student) => index.get(student.id)?.has(date))
  );
  const holidays = days.flatMap((date) => {
    const name = holidayName(date);
    return name ? [{ date, name }] : [];
  });
  const teacherNames = new Map(
    data.teachers.map((teacher) => [teacher.id, teacher.name])
  );

  return (
    <section aria-label="每週出席紀錄" className={panelClass}>
      <div className={`${toolbarClass} max-sm:px-3`}>
        <PeriodControl
          value={week}
          today={today}
          firstFullWeek={firstFullWeek}
          onChange={onWeek}
        />
        {canEdit && (
          <TeacherFilter
            teachers={data.teachers}
            value={selectedTeacher}
            onChange={setTeacherId}
          />
        )}
        {(canEdit || data.teachers.length > 0) && (
          <button
            type="button"
            className={`${primaryClass} ml-auto max-sm:min-h-10 max-sm:px-4`}
            onClick={() =>
              onDetail({
                kind: "day",
                date: days.includes(today) ? today : week,
              })
            }
          >
            <CalendarCheck aria-hidden="true" size={16} /> 點名
          </button>
        )}
      </div>
      {holidays.length > 0 && (
        <ul className="space-y-1 border-b border-border px-4 py-2 text-xs text-sky-200">
          {holidays.map(({ date, name }) => (
            <li key={date}>
              <time dateTime={date}>{displayDate(date)}</time>
              {` · ${name} · 固定課堂停課`}
            </li>
          ))}
        </ul>
      )}
      {students.length ? (
        <>
          <ScrollTable label={`${displayWeek(week)}出席紀錄`}>
            <thead>
              <tr>
                <th scope="col" className={stickyHeader}>
                  學生／年級
                </th>
                <DayColumns dates={dates} today={today} />
              </tr>
            </thead>
            <tbody>
              {students.map((student) => (
                <tr key={student.id}>
                  <th scope="row" className={stickyRow}>
                    <Link
                      href={`/cdf/students/${encodeURIComponent(student.id)}`}
                      className={rowNameClass}
                    >
                      {student.name}
                    </Link>
                    <p className="text-xs text-text-muted">{student.grade}</p>
                  </th>
                  {dates.map((date) => (
                    <AttendanceCell
                      key={date}
                      student={student}
                      date={date}
                      today={today}
                      items={index.get(student.id)?.get(date)}
                      teacherName={(id) =>
                        id ? (teacherNames.get(id) ?? "未知教師") : "未分配"
                      }
                      onDetail={onDetail}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          </ScrollTable>
          <p role="status" className="px-4 py-3 text-xs text-text-muted">
            顯示 {students.length} 位學生 · {dates.length} 個日期
          </p>
        </>
      ) : (
        <Empty>
          {teacherId
            ? "本週沒有這位教師的出席紀錄。"
            : canEdit
              ? "目前沒有學生。"
              : "本週沒有出席紀錄。"}
        </Empty>
      )}
    </section>
  );
}

function AttendanceCell({
  student,
  date,
  today,
  items,
  teacherName,
  onDetail,
}: {
  student: Student;
  date: string;
  today: string;
  items?: AttendanceItem[];
  teacherName: (id: string | null) => string;
  onDetail: (target: DetailTarget) => void;
}) {
  const lines = items?.map((item) => ({
    item,
    teacher: attendanceTeacher(item, teacherName),
  }));
  return (
    <td
      className={`border-b border-r border-border align-top ${dateTone(date, today)}`}
    >
      {lines && items && (
        <button
          type="button"
          className="grid min-w-36 w-full gap-2 px-2.5 py-2 text-start hover:bg-surface-elevated focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
          aria-label={[
            student.name,
            displayDate(date),
            ...lines.map(({ item, teacher }) =>
              [item.status, teacher].filter(Boolean).join(" ")
            ),
          ].join("、")}
          onClick={() => onDetail({ kind: "cell", student, date, items })}
        >
          {lines.map(({ item, teacher }) => (
            <span
              key={item.lesson.id}
              className="flex flex-wrap items-center gap-1.5 whitespace-nowrap"
            >
              <StatusTag status={item.status} />
              {teacher && (
                <span className="text-xs text-text-muted">{teacher}</span>
              )}
            </span>
          ))}
        </button>
      )}
    </td>
  );
}

export function HoursPage({
  data,
  month,
  today,
  onMonth,
  canEdit,
}: MonthProps & { canEdit: boolean }) {
  const [teacherSearch, setSearch] = useState("");
  const search = canEdit ? teacherSearch : "";
  const dates = useMemo(() => monthDates(month), [month]);
  const ordered = useMemo(() => orderedTeachers(data), [data]);
  const { byTeacher, missing } = useMemo(() => {
    const byTeacher = new Map<
      string,
      { daily: Map<string, number>; subtotal: number }
    >();
    const recorded = new Set<string>();
    for (const row of totals(data, month)) {
      let summary = byTeacher.get(row.teacher_id);
      if (!summary) {
        summary = { daily: new Map(), subtotal: 0 };
        byTeacher.set(row.teacher_id, summary);
      }
      summary.daily.set(row.date, row.hours);
      summary.subtotal += row.hours;
      recorded.add(row.date);
    }
    const missing = data.historical_attendance.filter(
      (row) =>
        row.date.startsWith(`${month}-`) &&
        !holidayName(row.date) &&
        !recorded.has(row.date) &&
        Object.values(row.attendance).some(
          (status) => status === "出席" || status === "缺席"
        )
    );
    return { byTeacher, missing };
  }, [data, month]);
  const { teachers, total } = useMemo(() => {
    const teachers = ordered.filter((teacher) => matches(teacher, search));
    const total = teachers.reduce(
      (sum, teacher) => sum + (byTeacher.get(teacher.id)?.subtotal ?? 0),
      0
    );
    return { teachers, total };
  }, [ordered, search, byTeacher]);

  return (
    <section aria-label="每月教學時數" className={panelClass}>
      <div className={`${toolbarClass} justify-between`}>
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <PeriodControl value={month} onChange={onMonth} today={today} />
          {canEdit && (
            <SearchField label="搜尋教師" value={search} onChange={setSearch} />
          )}
        </div>
        <p
          aria-live="polite"
          className="flex items-center gap-2 px-1 text-sm text-text-muted"
        >
          {canEdit && (search.trim() ? "篩選後" : "全體教師")}合計{" "}
          <strong className="font-mono text-lg text-foreground">
            {formatNumber(total)}
          </strong>{" "}
          小時
        </p>
      </div>
      {missing.length > 0 && (
        <p
          role="note"
          className="border-b border-border bg-amber-950/30 px-4 py-2 text-sm text-amber-200"
        >
          <strong>時數待核對</strong>　
          {missing.map((row) => displayDate(row.date)).join("、")}
          有學生出席或缺席，但原表未填寫教師時數。未計入合計。
        </p>
      )}
      {teachers.length ? (
        <ScrollTable label={`${displayMonth(month)}教學時數`}>
          <thead>
            <tr>
              <th scope="col" className={stickyHeader}>
                教師
              </th>
              <th
                scope="col"
                className="sticky top-0 z-10 min-w-14 border-b border-r border-border bg-surface px-2 py-2 text-center font-semibold"
              >
                合計
              </th>
              <DayColumns dates={dates} today={today} />
            </tr>
          </thead>
          <tbody>
            {teachers.map((teacher) => {
              const summary = byTeacher.get(teacher.id);
              return (
                <tr key={teacher.id}>
                  <th scope="row" className={stickyRow}>
                    <Link
                      href={`/cdf/teachers/${encodeURIComponent(teacher.id)}`}
                      className={rowNameClass}
                    >
                      {teacher.name}
                    </Link>
                  </th>
                  <td className="border-b border-r border-border bg-surface-elevated px-2 py-2 text-center font-mono font-medium">
                    {formatNumber(summary?.subtotal ?? 0)}
                  </td>
                  {dates.map((date) => {
                    const amount = summary?.daily.get(date);
                    return (
                      <td
                        key={date}
                        className={`border-b border-r border-border px-2 py-2 text-center font-mono ${dateTone(date, today)} ${amount === 0 ? "text-text-muted" : ""}`}
                      >
                        {amount === undefined ? "" : formatNumber(amount)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </ScrollTable>
      ) : (
        <Empty>沒有符合條件的教師。</Empty>
      )}
    </section>
  );
}
