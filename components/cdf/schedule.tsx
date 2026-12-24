"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { week as weekLessons } from "@/lib/cdf/engine";
import { holidayName } from "@/lib/cdf/holidays";
import type { Data } from "@/lib/cdf/types";
import {
  actionClass,
  dateTone,
  panelClass,
  PeriodControl,
  primaryClass,
  TeacherFilter,
  toolbarClass,
} from "./controls";
import { LessonButton, type DetailTarget } from "./details";
import type { EditTarget } from "./edit/CdfEditor";
import {
  displayDate,
  scheduleStart,
  scheduleTeacher,
  weekDates,
  weekdays,
} from "./view-data";

const teacherColors = [
  "border-l-violet-400",
  "border-l-emerald-400",
  "border-l-sky-400",
  "border-l-amber-400",
  "border-l-fuchsia-400",
  "border-l-teal-400",
  "border-l-rose-400",
];

export function SchedulePage({
  data,
  week,
  today,
  canEdit,
  onWeek,
  onDetail,
  onEdit,
}: {
  data: Data;
  week: string;
  today: string;
  canEdit: boolean;
  onWeek: (week: string) => void;
  onDetail: (target: DetailTarget) => void;
  onEdit: (target: EditTarget) => void;
}) {
  const [selectedTeacher, setTeacherId] = useState("");
  const teacherId = canEdit ? selectedTeacher : "";
  const days = weekDates(week);
  const lessons = weekLessons(data, week).filter(
    (lesson) => !teacherId || scheduleTeacher(lesson).teacherId === teacherId
  );
  const { firstScheduleDate, firstFullWeek } = scheduleStart(data.timetable);
  const selectedDate = days.includes(today) ? today : week;
  const teacherOrder = [
    ...new Set([
      ...data.timetable.map((slot) => slot.teacher),
      ...data.teachers.map((teacher) => teacher.id),
    ]),
  ];

  return (
    <section className={panelClass} aria-label="每週課堂時間表">
      <div className={`${toolbarClass} justify-between`}>
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <PeriodControl
            value={week}
            today={today}
            firstFullWeek={firstFullWeek}
            onChange={onWeek}
          />
          {canEdit && (
            <TeacherFilter
              teachers={data.teachers}
              value={teacherId}
              onChange={setTeacherId}
            />
          )}
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={actionClass}
              onClick={() => onEdit({ kind: "lesson", date: selectedDate })}
            >
              <Plus size={15} aria-hidden="true" /> 新增單次課堂
            </button>
            <button
              type="button"
              className={primaryClass}
              onClick={() => onEdit({ kind: "slot", date: selectedDate })}
            >
              <Plus size={15} aria-hidden="true" /> 新增固定課堂
            </button>
          </div>
        )}
      </div>
      {firstScheduleDate && week < firstScheduleDate && (
        <p className="border-b border-border px-4 py-2 text-xs text-text-muted">
          課表由 {displayDate(firstScheduleDate, true)} 起生效
        </p>
      )}
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-b-xl bg-border sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-7">
        {days.map((date, index) => {
          const scheduled = lessons.filter((lesson) => lesson.date === date);
          const holiday = holidayName(date);
          return (
            <section
              key={date}
              aria-label={displayDate(date)}
              className="min-w-0 bg-surface"
            >
              <h2
                className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b border-border px-3 py-2.5 text-sm font-semibold ${dateTone(date, today)}`}
              >
                星期{weekdays[index]}
                <time
                  dateTime={date}
                  aria-current={date === today ? "date" : undefined}
                  className={`text-xs font-normal ${date === today ? "text-violet-300" : "text-text-muted"}`}
                >
                  {displayDate(date)}
                </time>
              </h2>
              <div className="grid gap-2 p-2">
                {holiday && (
                  <p className="px-1 py-2 text-xs text-sky-200">
                    {holiday} · 固定課堂停課
                  </p>
                )}
                {scheduled.map((lesson) => (
                  <LessonButton
                    key={lesson.id}
                    data={data}
                    lesson={lesson}
                    onClick={() => onDetail({ kind: "lesson", lesson })}
                    color={
                      teacherColors[
                        Math.max(
                          teacherOrder.indexOf(
                            scheduleTeacher(lesson).teacherId
                          ),
                          0
                        ) % teacherColors.length
                      ]
                    }
                  />
                ))}
                {!scheduled.length && !holiday && (
                  <p className="px-1 py-2 text-xs text-text-muted">
                    {firstScheduleDate && date < firstScheduleDate
                      ? "未有課表資料"
                      : "沒有課堂"}
                  </p>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </section>
  );
}
