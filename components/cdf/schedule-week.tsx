import { ChevronRight } from "lucide-react";
import type { CSSProperties } from "react";
import { holidayName } from "@/lib/cdf/holidays";
import type { Lesson } from "@/lib/cdf/types";
import { Empty, StatusTag } from "./controls";
import type { ScheduleLesson, TeacherWeek } from "./schedule-data";
import styles from "./schedule.module.css";
import { dayIndex, displayDate, weekdays } from "./view-data";

const teacherColors = [
  "#c5a7fa",
  "#79dfc9",
  "#91cbff",
  "#f9cb7b",
  "#efa8e6",
  "#a9dfa0",
  "#ffa6b5",
];

function teacherTint(index: number) {
  return {
    "--teacher-color": teacherColors[index % teacherColors.length],
  } as CSSProperties;
}

export function ScheduleWeek({
  days,
  today,
  rows,
  emptyMessage,
  onOpen,
}: {
  days: string[];
  today: string;
  rows: TeacherWeek[];
  emptyMessage: string;
  onOpen: (lesson: Lesson) => void;
}) {
  const holidays = days.flatMap((date) => {
    const name = holidayName(date);
    return name ? [{ date, name }] : [];
  });
  return (
    <>
      <div className="hidden overflow-clip rounded-xl border border-border bg-[#151517] @min-[62rem]:block">
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-sm"
          aria-label="按教師排列的每週課堂"
        >
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky top-0 left-0 z-20 w-[10%] border-r border-b border-border bg-[#1b1b1e] px-2 py-5 font-medium text-text-muted"
              >
                教師
              </th>
              {days.map((date, index) => {
                const holiday = holidays.find((entry) => entry.date === date);
                return (
                  <th
                    key={date}
                    scope="col"
                    className={`sticky top-0 z-10 border-b border-border px-1 py-5 font-normal not-last:border-r ${date === today ? "bg-violet-950" : "bg-[#1b1b1e]"}`}
                  >
                    <time
                      dateTime={date}
                      aria-current={date === today ? "date" : undefined}
                      className="inline-flex items-center gap-2"
                    >
                      <span
                        className={
                          index >= 5 ? "text-violet-300" : "text-neutral-300"
                        }
                      >
                        星期{weekdays[index]}
                      </span>
                      <strong className="text-xl tabular-nums">
                        {Number(date.slice(8))}
                      </strong>
                    </time>
                    {holiday && (
                      <p className="mt-1 text-xs text-sky-200">
                        {holiday.name} · 固定課堂停課
                      </p>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.id}
                className={`${styles.teacherTint} [&:not(:last-child)>*]:border-b`}
                style={teacherTint(row.colorIndex)}
              >
                <th
                  scope="row"
                  className="sticky left-0 z-[5] border-r border-border bg-[#19191c] px-2 py-5 align-top font-normal"
                >
                  <span className="flex flex-col items-center gap-1.5">
                    <TeacherAvatar name={row.name} />
                    <strong className="text-base wrap-anywhere">
                      {row.name}
                    </strong>
                    <WeeklyCount row={row} />
                  </span>
                </th>
                {days.map((date) => (
                  <td
                    key={date}
                    className="border-border p-1.5 align-top not-last:border-r @min-[72rem]:p-2.5"
                  >
                    <div className="grid gap-2">
                      {row.lessonsByDate.get(date)?.map((entry) => (
                        <ScheduleLessonButton
                          key={entry.lesson.id}
                          entry={entry}
                          onOpen={onOpen}
                        />
                      ))}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={8}>
                  <Empty>{emptyMessage}</Empty>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="space-y-4 @min-[62rem]:hidden">
        {!!holidays.length && (
          <ul className="space-y-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-sky-200">
            {holidays.map(({ date, name }) => (
              <li key={date}>
                <time dateTime={date}>{displayDate(date)}</time> {name} ·
                固定課堂停課
              </li>
            ))}
          </ul>
        )}
        {rows.map((row, index) => (
          <details
            key={row.id}
            open={index < 2}
            className={`group min-w-0 overflow-hidden rounded-xl border border-border bg-surface ${styles.teacherTint}`}
            style={teacherTint(row.colorIndex)}
          >
            <summary
              className={`flex min-h-[3.75rem] cursor-pointer list-none items-center gap-2.5 px-3 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden ${styles.teacherSummary}`}
            >
              <TeacherAvatar name={row.name} />
              <strong className="min-w-0 flex-1 text-base wrap-anywhere">
                {row.name}
              </strong>
              <WeeklyCount row={row} />
              <ChevronRight
                size={16}
                aria-hidden="true"
                className="shrink-0 text-[var(--teacher-color)] group-open:rotate-90"
              />
            </summary>
            <ul>
              {[...row.lessonsByDate].map(([date, entries]) => (
                <li
                  key={date}
                  className="grid grid-cols-[3.5rem_minmax(0,1fr)] border-t border-border"
                >
                  <time
                    dateTime={date}
                    aria-label={displayDate(date)}
                    aria-current={date === today ? "date" : undefined}
                    className={`my-3.5 grid content-start gap-0.5 border-r border-border text-center ${date === today ? "text-violet-300" : ""}`}
                  >
                    <strong className="font-semibold tabular-nums">
                      {Number(date.slice(8))}
                    </strong>
                    <span className="text-xs text-text-muted">
                      週{weekdays[dayIndex(date)]}
                    </span>
                  </time>
                  <ul className="divide-y divide-border">
                    {entries.map((entry) => (
                      <li key={entry.lesson.id}>
                        <ScheduleLessonButton
                          entry={entry}
                          onOpen={onOpen}
                          compact
                        />
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </details>
        ))}
        {!rows.length && (
          <div className="rounded-xl border border-border bg-surface">
            <Empty>{emptyMessage}</Empty>
          </div>
        )}
      </div>
    </>
  );
}

function TeacherAvatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-8 shrink-0 place-items-center rounded-full text-sm font-semibold @min-[62rem]:size-9 @min-[62rem]:text-base ${styles.avatar}`}
    >
      {Array.from(name)[0]}
    </span>
  );
}

function WeeklyCount({ row }: { row: TeacherWeek }) {
  return (
    <span className="shrink-0 text-xs tabular-nums text-[var(--teacher-color)] @min-[62rem]:text-text-muted">
      {row.active} 堂{row.cancelled > 0 && ` · 取消 ${row.cancelled} 堂`}
    </span>
  );
}

function ScheduleLessonButton({
  entry,
  onOpen,
  compact = false,
}: {
  entry: ScheduleLesson;
  onOpen: (lesson: Lesson) => void;
  compact?: boolean;
}) {
  const { lesson, status, substitute, students, moreStudents } = entry;
  const badges = (status || substitute) && (
    <span className="flex flex-wrap gap-1">
      {status && <StatusTag status={status} />}
      {substitute && <StatusTag status="代課" />}
    </span>
  );

  return (
    <button
      type="button"
      onClick={() => onOpen(lesson)}
      className={`w-full min-w-0 text-start transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${styles.lesson} ${status === "已取消" ? styles.cancelled : ""} ${compact ? `grid min-h-[4.625rem] grid-cols-[3.5rem_minmax(0,1fr)_auto] items-start gap-2 px-2.5 py-3 ${styles.mobileLesson}` : `grid min-h-[6.5rem] content-start gap-1 rounded-[0.625rem] border px-1.5 py-3 @min-[72rem]:px-2.5 ${styles.desktopLesson}`}`}
    >
      <span
        className={`font-semibold tabular-nums ${styles.lessonTime} ${compact ? "grid gap-0.5" : "text-sm"}`}
      >
        <time dateTime={lesson.start}>{lesson.start}</time>
        <span className={compact ? "sr-only" : undefined}> – </span>
        <time
          dateTime={lesson.end}
          className={compact ? "text-sm text-neutral-300" : undefined}
        >
          {lesson.end}
        </time>
      </span>
      <span className="grid min-w-0 gap-1">
        <span className="flex flex-wrap items-start justify-between gap-1">
          <strong className="min-w-0 text-base leading-tight wrap-anywhere">
            {lesson.subject}
          </strong>
          {compact && badges}
        </span>
        {!!students.length && (
          <span className="text-[0.8125rem] leading-snug wrap-anywhere text-neutral-300">
            {students.join("、")}
            {moreStudents > 0 && (
              <>
                {" "}
                <span
                  className="inline-block rounded bg-white/10 px-1 text-xs font-semibold text-foreground"
                  aria-hidden="true"
                >
                  +{moreStudents}
                </span>
                <span className="sr-only">另有 {moreStudents} 位學生</span>
              </>
            )}
          </span>
        )}
      </span>
      {compact ? (
        <ChevronRight
          size={15}
          aria-hidden="true"
          className="self-center text-text-muted"
        />
      ) : (
        badges
      )}
    </button>
  );
}
