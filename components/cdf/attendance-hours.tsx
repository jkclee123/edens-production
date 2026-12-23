"use client";

import { CalendarCheck } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { lessons, totals } from "@/lib/cdf/engine";
import type { Data, Student } from "@/lib/cdf/types";
import {
  DayColumns,
  Empty,
  FilterSelect,
  PeriodControl,
  RosterPicker,
  ScrollTable,
  SearchField,
  StatusTag,
  dateTone,
  panelClass,
  primaryClass,
  rowNameClass,
  toolbarClass,
} from "./controls";
import {
  attendanceIndex,
  attendanceStatuses,
  attendanceTeacher,
  displayDate,
  displayMonth,
  formatNumber,
  lessonTime,
  matches,
  monthDates,
  orderedTeachers,
  type AttendanceItem,
} from "./view-data";
import type { DetailTarget } from "./details";

type MonthProps = {
  data: Data;
  month: string;
  today: string;
  onMonth: (month: string) => void;
};

function selectOptions(label: string, values: string[]) {
  return [
    { value: "", label },
    ...values.map((value) => ({ value, label: value })),
  ];
}

const stickyHeader =
  "sticky top-0 left-0 z-20 min-w-32 border-r border-b border-border bg-surface px-3 py-2 text-start font-semibold";
const stickyRow =
  "sticky left-0 z-[5] border-r border-b border-border bg-surface px-3 py-2 text-start align-top font-normal";

export function AttendancePage({
  data,
  month,
  today,
  onMonth,
  onDetail,
  canEdit,
}: MonthProps & {
  canEdit: boolean;
  onDetail: (target: DetailTarget) => void;
}) {
  const [search, setSearch] = useState("");
  const [grade, setGrade] = useState("");
  const [status, setStatus] = useState("");
  const [all, setAll] = useState(false);
  const { days, index } = useMemo(() => {
    const days = monthDates(month);
    return {
      days,
      index: attendanceIndex(
        data,
        days,
        lessons(data, days[0], days[days.length - 1]),
        status
      ),
    };
  }, [data, month, status]);
  const roster = data.students.filter((student) => student.active || all);
  const grades = [
    ...new Set(roster.map((student) => student.grade).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, "zh-Hant-HK", { numeric: true }));
  const students = roster.filter(
    (student) =>
      matches(student, search) &&
      (!grade || student.grade === grade) &&
      (!status || index.has(student.id))
  );
  const dates = days.filter((date) =>
    students.some((student) => index.get(student.id)?.has(date))
  );
  const teacherNames = new Map(
    data.teachers.map((teacher) => [teacher.id, teacher.name])
  );

  return (
    <section aria-label="每月出席紀錄" className={panelClass}>
      <div className={`${toolbarClass} justify-between`}>
        <PeriodControl value={month} onChange={onMonth} today={today} />
        {canEdit && (
          <button
            type="button"
            className={primaryClass}
            onClick={() =>
              onDetail({
                kind: "day",
                date: today.startsWith(month) ? today : days[0],
              })
            }
          >
            <CalendarCheck aria-hidden="true" size={16} /> 點名
          </button>
        )}
      </div>
      <div className={toolbarClass}>
        <RosterPicker
          data={data}
          all={all}
          onChange={(value) => {
            setAll(value);
            setGrade("");
          }}
        />
        <SearchField value={search} onChange={setSearch} label="搜尋學生" />
        <FilterSelect
          label="年級"
          value={grade}
          onChange={setGrade}
          options={selectOptions("所有年級", grades)}
        />
        <FilterSelect
          label="出席狀態"
          value={status}
          onChange={setStatus}
          options={selectOptions("所有狀態", attendanceStatuses)}
        />
      </div>
      {dates.length ? (
        <>
          <ScrollTable label={`${displayMonth(month)}出席紀錄`}>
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
          {students.length
            ? "本月沒有已記錄的出席資料。"
            : "沒有符合條件的學生。"}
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
    time: item.lesson ? lessonTime(item.lesson) : "全日紀錄",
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
            ...lines.map(({ item, time, teacher }) =>
              [time, item.status, teacher].filter(Boolean).join(" ")
            ),
          ].join("、")}
          onClick={() => onDetail({ kind: "cell", student, date, items })}
        >
          {lines.map(({ item, time, teacher }, index) => (
            <span
              key={item.lesson?.id ?? index}
              className="grid gap-0.5 whitespace-nowrap"
            >
              <span className="font-mono text-xs text-text-muted">{time}</span>
              <span className="flex flex-wrap items-center gap-1.5">
                <StatusTag status={item.status} />
                {teacher && (
                  <span className="text-xs text-text-muted">{teacher}</span>
                )}
              </span>
            </span>
          ))}
        </button>
      )}
    </td>
  );
}

export function HoursPage({ data, month, today, onMonth }: MonthProps) {
  const [search, setSearch] = useState("");
  const dates = monthDates(month);
  const rows = totals(data, month);
  const recorded = new Set(rows.map((row) => row.date));
  const teachers = orderedTeachers(data).filter((teacher) =>
    matches(teacher, search)
  );
  const teacherIds = new Set(teachers.map((teacher) => teacher.id));
  const total = rows.reduce(
    (sum, row) => (teacherIds.has(row.teacher_id) ? sum + row.hours : sum),
    0
  );
  const missing = data.historical_attendance.filter(
    (row) =>
      row.date.startsWith(`${month}-`) &&
      !recorded.has(row.date) &&
      Object.values(row.attendance).some(
        (status) => status === "出席" || status === "缺席"
      )
  );

  return (
    <section aria-label="每月教學時數" className={panelClass}>
      <div className={`${toolbarClass} justify-between`}>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodControl value={month} onChange={onMonth} today={today} />
          <SearchField label="搜尋教師" value={search} onChange={setSearch} />
        </div>
        <p
          aria-live="polite"
          className="flex items-center gap-2 px-1 text-sm text-text-muted"
        >
          {search.trim() ? "篩選後" : "全體教師"}合計{" "}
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
              const entries = rows.filter(
                (row) => row.teacher_id === teacher.id
              );
              const daily = new Map(
                entries.map((row) => [row.date, row.hours])
              );
              const subtotal = entries.reduce((sum, row) => sum + row.hours, 0);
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
                    {formatNumber(subtotal)}
                  </td>
                  {dates.map((date) => {
                    const amount = daily.get(date);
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
