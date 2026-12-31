import { CalendarCheck, ChevronDown, LoaderCircle } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { totals, week as weekLessons } from "@/lib/cdf/engine";
import { holidayName } from "@/lib/cdf/holidays";
import type { Data, Status, Student } from "@/lib/cdf/types";
import {
  DayColumns,
  Empty,
  PeriodControl,
  ScrollTable,
  SearchField,
  StatusTag,
  statusColors,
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
  dayIndex,
  displayDate,
  displayMonth,
  displayWeek,
  formatNumber,
  matches,
  monthDates,
  orderedTeachers,
  scheduleStart,
  weekDates,
  weekdays,
  weeklyAttendanceOrder,
  type AttendanceItem,
} from "./view-data";
import {
  MarkOptions,
  rollCallRows,
  useAttendanceSaves,
  useOpeningOrder,
  type RollCallActions,
  type RollCallRow,
} from "./student-roll-call";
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
  linkedAttendanceDate,
  rollCall,
}: {
  data: Data;
  week: string;
  today: string;
  onWeek: (week: string) => void;
  canEdit: boolean;
  onDetail: (target: DetailTarget) => void;
  linkedAttendanceDate?: string;
  rollCall: RollCallActions;
}) {
  const [selectedTeacher, setTeacherId] = useState("");
  const [selectedDate, setSelectedDate] = useState(linkedAttendanceDate);
  const teacherId = canEdit ? selectedTeacher : data.teachers[0]?.id;
  const { days, index } = useMemo(() => {
    const days = weekDates(week);
    return {
      days,
      index:
        canEdit || teacherId
          ? attendanceIndex(data, days, weekLessons(data, week), {
              teacherId,
              includePending: true,
            })
          : new Map<string, Map<string, AttendanceItem[]>>(),
    };
  }, [data, week, canEdit, teacherId]);
  const { firstFullWeek } = scheduleStart(data.timetable);
  const students =
    canEdit && !teacherId
      ? data.students
      : data.students.filter((student) => index.has(student.id));
  const dates = days.filter((date) =>
    students.some((student) => index.get(student.id)?.has(date))
  );
  const teacherNames = new Map(
    data.teachers.map((teacher) => [teacher.id, teacher.name])
  );
  const teacherName = (id: string | null) =>
    id ? (teacherNames.get(id) ?? "未知教師") : "未分配";
  const { priorityDate, orderedStudents } = weeklyAttendanceOrder(
    students,
    dates,
    index,
    today,
    teacherName,
    selectedDate
  );
  const todayInWeek = days.find((date) => date === today);
  const dayDate =
    days.find((date) => date === selectedDate) ??
    todayInWeek ??
    priorityDate ??
    week;
  // When the day has records, it is also the weekly table's priority date.
  const dayRows = orderedStudents.flatMap((student) => {
    const items = index.get(student.id)?.get(dayDate);
    return items ? [{ student, items }] : [];
  });
  const weeklyRows = useMemo(
    () =>
      new Map(
        days.map((date) => {
          const rows = data.students.flatMap((student) => {
            const items = index.get(student.id)?.get(date);
            return items ? [{ student, items }] : [];
          });
          const records = rollCallRows(data, date, rows, "attendance");
          return [
            date,
            new Map(records.map((row) => [row.student.id, row.classes])),
          ];
        })
      ),
    [data, days, index]
  );
  // Keep the highlighted sort column and its rows together while marks change.
  const [sort, setSort] = useState<{ version: number; date?: string }>({
    version: 0,
  });
  function resetSort() {
    setSort((previous) => ({ version: previous.version + 1 }));
  }
  const { enqueue, saving, error } = useAttendanceSaves(rollCall);
  const edits: AttendanceEdits = {
    saving,
    onMark(student, lesson, status) {
      void enqueue({
        date: lesson.date,
        name: student.name,
        change: { studentId: student.id, marks: { [lesson.id]: status } },
      });
    },
  };
  const openRollCall = (date: string) =>
    onDetail({ kind: "day", date, teacherId });

  return (
    <section aria-label="出席紀錄" className={panelClass}>
      <div className={`${toolbarClass} max-sm:px-3`}>
        <PeriodControl
          value={week}
          today={today}
          firstFullWeek={firstFullWeek}
          mobileDay={{ date: dayDate, select: setSelectedDate }}
          onChange={(value) => {
            resetSort();
            onWeek(value);
          }}
        />
        {canEdit && (
          <TeacherFilter
            teachers={data.teachers}
            value={selectedTeacher}
            onChange={(value) => {
              resetSort();
              setTeacherId(value);
            }}
          />
        )}
        {(canEdit || data.teachers.length > 0) && (
          <RollCallButton onClick={() => openRollCall(dayDate)} />
        )}
      </div>
      {error && (
        <p
          role="alert"
          className="sticky top-0 z-10 bg-surface px-3 py-2 text-sm text-amber-300"
        >
          {error}
        </p>
      )}
      <div className="md:hidden">
        <div
          role="group"
          aria-label="選擇出席紀錄日期"
          className="grid grid-cols-7 gap-0.5 border-b border-border px-2 py-2"
        >
          {days.map((date) => {
            const weekday = weekdays[dayIndex(date)];
            const selected = date === dayDate;
            const isToday = date === today;
            return (
              <button
                key={date}
                type="button"
                aria-label={`${displayDate(date, true)}星期${weekday}`}
                aria-current={isToday ? "date" : undefined}
                aria-pressed={selected}
                className={`grid min-h-14 min-w-0 content-center justify-items-center rounded-md border text-sm leading-tight tabular-nums focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${selected ? "border-violet-400 bg-violet-950 text-violet-100" : "border-transparent text-foreground hover:bg-surface-elevated"}`}
                onClick={() => setSelectedDate(date)}
              >
                <span className="text-xs text-text-muted">{weekday}</span>
                <time dateTime={date} className="font-semibold">
                  {Number(date.slice(8))}
                </time>
                <span
                  aria-hidden="true"
                  className={`text-[0.625rem] leading-tight text-violet-300 ${isToday ? "" : "invisible"}`}
                >
                  今天
                </span>
              </button>
            );
          })}
        </div>
        <h2 className="px-3 pt-3 text-sm font-semibold">
          {displayDate(dayDate)}
        </h2>
        {dayRows.length ? (
          <MobileAttendanceRows
            key={`${dayDate}:${teacherId}`}
            rows={rollCallRows(data, dayDate, dayRows)}
            teacherName={teacherName}
            edits={{
              saving,
              onMark(student, lesson, status) {
                // Keep the selected day open after its last pending mark.
                setSelectedDate(dayDate);
                edits.onMark(student, lesson, status);
              },
            }}
          />
        ) : (
          <Empty>
            {teacherId ? "當日沒有這位教師的出席紀錄。" : "當日沒有出席紀錄。"}
          </Empty>
        )}
      </div>
      <div className="hidden md:block">
        {students.length ? (
          <>
            <ScrollTable label={`${displayWeek(week)}出席紀錄`}>
              <thead>
                <tr>
                  <th scope="col" className={stickyHeader}>
                    學生／年級
                  </th>
                  <DayColumns
                    dates={dates}
                    today={today}
                    sort={{
                      date:
                        selectedDate && dates.includes(selectedDate)
                          ? selectedDate
                          : sort.date && dates.includes(sort.date)
                            ? sort.date
                            : priorityDate,
                      selectedDate,
                      onDate: (date) => {
                        resetSort();
                        setSelectedDate(date);
                      },
                    }}
                  />
                </tr>
              </thead>
              <WeeklyAttendanceRows
                key={`${week}:${teacherId}:${selectedDate}:${sort.version}`}
                students={orderedStudents}
                dates={dates}
                today={today}
                weeklyRows={weeklyRows}
                teacherName={teacherName}
                edits={{
                  saving,
                  onMark(student, lesson, status) {
                    if (!sort.date) setSort({ ...sort, date: priorityDate });
                    edits.onMark(student, lesson, status);
                  },
                }}
              />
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
      </div>
    </section>
  );
}

function RollCallButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className={`${primaryClass} ml-auto max-sm:min-h-10 max-sm:px-4`}
      onClick={onClick}
    >
      <CalendarCheck aria-hidden="true" size={16} /> 點名
    </button>
  );
}

type AttendanceClass = RollCallRow["classes"][number];
type AttendanceEdits = {
  saving: ReturnType<typeof useAttendanceSaves>["saving"];
  onMark: (
    student: Student,
    lesson: AttendanceClass["lesson"],
    status: Status
  ) => void;
};

function WeeklyAttendanceRows({
  students,
  dates,
  today,
  weeklyRows,
  teacherName,
  edits,
}: {
  students: Student[];
  dates: string[];
  today: string;
  weeklyRows: Map<string, Map<string, AttendanceClass[]>>;
  teacherName: (id: string | null) => string;
  edits: AttendanceEdits;
}) {
  const ordered = useOpeningOrder(students, (student) => student.id);
  return (
    <tbody>
      {ordered.map((student) => (
        <tr key={student.id}>
          <th scope="row" className={stickyRow}>
            <p className="max-w-48 font-medium wrap-anywhere">{student.name}</p>
            <p className="text-xs text-text-muted">{student.grade}</p>
          </th>
          {dates.map((date) => {
            const classes = weeklyRows.get(date)?.get(student.id);
            return (
              <td
                key={date}
                className={`border-b border-r border-border align-top ${dateTone(date, today)}`}
              >
                {classes && (
                  <WeeklyAttendanceCell
                    student={student}
                    classes={classes}
                    teacherName={teacherName}
                    edits={edits}
                  />
                )}
              </td>
            );
          })}
        </tr>
      ))}
    </tbody>
  );
}

function WeeklyAttendanceCell({
  student,
  classes,
  teacherName,
  edits,
}: {
  student: Student;
  classes: AttendanceClass[];
  teacherName: (id: string | null) => string;
  edits: AttendanceEdits;
}) {
  const ordered = useOpeningOrder(classes, (item) => item.lesson.id);
  return (
    <div className="min-w-26 divide-y divide-border px-1.5">
      {ordered.map((item) => {
        const teacher = attendanceTeacher(item, teacherName);
        return (
          <div
            key={item.lesson.id}
            className="grid justify-items-center gap-1 py-1.5"
          >
            <LessonSummary
              start={item.lesson.start}
              teacher={teacher}
              subject={classes.length > 1 ? item.lesson.subject : undefined}
            />
            <AttendanceMark
              student={student}
              item={item}
              teacher={teacher}
              edits={edits}
            />
          </div>
        );
      })}
    </div>
  );
}

function LessonSummary({
  start,
  grade,
  teacher,
  subject,
}: {
  start: string;
  grade?: string;
  teacher: string;
  subject?: string;
}) {
  return (
    <p className="text-xs text-text-muted wrap-anywhere md:max-w-36 md:text-center">
      <time
        dateTime={start}
        className="font-medium text-foreground tabular-nums"
      >
        {start}
      </time>
      {" · "}
      {grade && `${grade} · `}
      {teacher}
      {subject && <span className="block">{subject}</span>}
    </p>
  );
}

function MobileAttendanceRows({
  rows,
  teacherName,
  edits,
}: {
  rows: RollCallRow[];
  teacherName: (id: string | null) => string;
  edits: AttendanceEdits;
}) {
  const ordered = useOpeningOrder(rows, ({ student }) => student.id);
  return (
    <ul className="divide-y divide-border px-3 pb-1">
      {ordered.map(({ student, classes }) => {
        const pending = edits.saving.some(
          ({ change }) => change.studentId === student.id
        );
        return (
          <li key={student.id} aria-busy={pending} className="grid gap-2 py-2">
            {classes.map((item, index) => {
              const { lesson } = item;
              const teacher = attendanceTeacher(item, teacherName);
              return (
                <div
                  key={lesson.id}
                  className="flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 text-sm wrap-anywhere">
                    {index === 0 && (
                      <p className="font-medium">{student.name}</p>
                    )}
                    <LessonSummary
                      start={lesson.start}
                      grade={index === 0 ? student.grade : undefined}
                      teacher={teacher}
                      subject={classes.length > 1 ? lesson.subject : undefined}
                    />
                  </div>
                  <AttendanceMark
                    student={student}
                    item={item}
                    teacher={teacher}
                    edits={edits}
                  />
                </div>
              );
            })}
          </li>
        );
      })}
    </ul>
  );
}

function AttendanceMark({
  student,
  item,
  teacher,
  edits,
}: {
  student: Student;
  item: AttendanceClass;
  teacher: string;
  edits: AttendanceEdits;
}) {
  if (!item.editable) {
    return (
      <StatusTag
        status={
          item.status === "待記錄" ? (item.closed ?? item.status) : item.status
        }
      />
    );
  }
  const { lesson, mark } = item;
  const pending = edits.saving.find(
    ({ change }) =>
      change.studentId === student.id && Object.hasOwn(change.marks, lesson.id)
  );
  const savingMark = pending?.change.marks[lesson.id];
  const value = savingMark === undefined ? mark : savingMark;
  return (
    <div className="relative w-28 shrink-0 md:w-22">
      <select
        aria-label={`${student.name} ${displayDate(lesson.date)} ${lesson.start} ${lesson.subject} ${teacher} 出席狀態`}
        value={value ?? ""}
        disabled={savingMark !== undefined}
        onChange={(event) =>
          edits.onMark(student, lesson, (event.target.value || null) as Status)
        }
        className={`peer min-h-11 w-full appearance-none rounded-lg border border-border pr-7 pl-2 text-center text-base font-medium focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-70 md:absolute md:inset-0 md:h-full md:min-h-0 md:opacity-0 md:disabled:opacity-0 ${statusColors[value ?? ""] ?? "bg-surface-elevated text-foreground"}`}
      >
        <MarkOptions targets={[item]} studentId={student.id} />
      </select>
      {/* Keep the longer option explanations in the native menu. */}
      <span
        aria-hidden="true"
        className={`pointer-events-none hidden min-h-7 items-center justify-center rounded-md border border-current/10 pr-5 pl-1.5 text-xs font-medium peer-hover:border-current/40 peer-focus-visible:outline-2 peer-focus-visible:outline-accent peer-disabled:opacity-70 md:flex ${statusColors[value ?? ""] ?? "bg-surface-elevated/60 text-text-muted"}`}
      >
        {value || "待記錄"}
      </span>
      <span className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 md:end-1.5 md:text-text-muted">
        {savingMark !== undefined ? (
          <span role="status">
            <LoaderCircle
              aria-hidden="true"
              size={16}
              className="motion-safe:animate-spin"
            />
            <span className="sr-only">儲存中…</span>
          </span>
        ) : (
          <ChevronDown aria-hidden="true" size={16} className="md:size-3.5" />
        )}
      </span>
    </div>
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
    const teachers = ordered.filter(
      (teacher) => teacher.active && matches(teacher, search)
    );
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
                      to="/cdf/teachers/$personId"
                      params={{ personId: teacher.id }}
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
