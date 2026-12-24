"use client";

import { ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useState } from "react";
import type { Data, Lesson } from "@/lib/cdf/types";
import {
  actionClass,
  fieldClass,
  primaryClass,
  TeacherFilter,
  ToolbarDisclosure,
} from "./controls";
import type { DetailTarget } from "./details";
import type { EditTarget } from "./edit/CdfEditor";
import { scheduleRows } from "./schedule-data";
import { ScheduleWeek } from "./schedule-week";
import {
  displayDate,
  isDate,
  monday,
  scheduleStart,
  shiftDate,
  weekDates,
} from "./view-data";

const weekButton = `${actionClass} min-h-11 @min-[55rem]:min-h-10`;
const menuButton =
  "block min-h-10 w-full rounded-md px-3 text-start text-sm hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent";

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
  const rows = scheduleRows(data, week, teacherId);
  const { firstScheduleDate, firstFullWeek } = scheduleStart(data.timetable);
  const selectedDate = days.includes(today) ? today : week;
  const emptyMessage =
    firstScheduleDate && days[6] < firstScheduleDate
      ? "未有課表資料"
      : "本週沒有課堂";
  const openLesson = (lesson: Lesson) => onDetail({ kind: "lesson", lesson });

  return (
    <section className="@container min-w-0" aria-label="每週課堂時間表">
      <div className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-4 @min-[55rem]:mb-6 @min-[55rem]:grid-cols-[auto_minmax(0,1fr)_auto] @min-[55rem]:gap-x-8">
        <h2 className="font-display text-2xl font-bold tracking-tight @min-[55rem]:text-3xl">
          時間表
        </h2>
        <WeekNavigation
          week={week}
          today={today}
          firstFullWeek={firstFullWeek}
          onWeek={onWeek}
        />
        {canEdit && (
          <div className="col-start-2 row-start-1 flex items-center justify-end gap-2 @min-[55rem]:col-start-3">
            <TeacherFilter
              teachers={data.teachers}
              value={teacherId}
              onChange={setTeacherId}
              className="h-11 w-[6.5rem] cursor-pointer bg-surface-elevated px-2 @min-[55rem]:h-10 @min-[55rem]:w-28"
            />
            <ToolbarDisclosure
              labelClass={`${primaryClass} min-h-11 gap-1.5 px-2.5 @min-[55rem]:min-h-10 @min-[55rem]:gap-2 @min-[55rem]:px-3`}
              label={
                <>
                  <Plus size={16} aria-hidden="true" />
                  <span>
                    新增<span className="hidden @min-[55rem]:inline">課堂</span>
                  </span>
                  <ChevronDown size={13} aria-hidden="true" />
                </>
              }
            >
              {(close) => (
                <>
                  <button
                    type="button"
                    className={menuButton}
                    onClick={() => {
                      close();
                      onEdit({ kind: "lesson", date: selectedDate });
                    }}
                  >
                    新增單次課堂
                  </button>
                  <button
                    type="button"
                    className={menuButton}
                    onClick={() => {
                      close();
                      onEdit({ kind: "slot", date: selectedDate });
                    }}
                  >
                    新增固定課堂
                  </button>
                </>
              )}
            </ToolbarDisclosure>
          </div>
        )}
      </div>
      {firstScheduleDate && week < firstScheduleDate && (
        <p className="mb-3 text-xs text-text-muted">
          課表由 {displayDate(firstScheduleDate, true)} 起生效
        </p>
      )}
      <ScheduleWeek
        days={days}
        today={today}
        rows={rows}
        emptyMessage={emptyMessage}
        onOpen={openLesson}
      />
    </section>
  );
}

function WeekNavigation({
  week,
  today,
  firstFullWeek,
  onWeek,
}: {
  week: string;
  today: string;
  firstFullWeek?: string;
  onWeek: (week: string) => void;
}) {
  function changeWeek(date: string) {
    if (!isDate(date)) return;
    const start = monday(date);
    if (isDate(start) && isDate(shiftDate(start, 6))) onWeek(start);
  }

  const end = shiftDate(week, 6);
  const sameMonth = week.slice(0, 7) === end.slice(0, 7);
  const rangeEnd = sameMonth
    ? `${Number(end.slice(8))}日`
    : displayDate(end, week.slice(0, 4) !== end.slice(0, 4));
  const start = displayDate(week, true);
  return (
    <div className="col-span-2 row-start-2 flex min-w-0 items-center gap-1.5 @min-[31rem]:max-w-lg @min-[55rem]:col-span-1 @min-[55rem]:col-start-2 @min-[55rem]:row-start-1 @min-[55rem]:justify-self-start">
      <button
        type="button"
        className={`${weekButton} w-10 px-0`}
        aria-label="上一週"
        onClick={() => changeWeek(shiftDate(week, -7))}
      >
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
      <ToolbarDisclosure
        align="start"
        className="min-w-0 flex-1"
        labelClass="flex min-h-11 w-full items-center justify-center gap-1 rounded-lg text-center text-[0.8125rem] leading-tight font-medium hover:bg-border focus-visible:outline-2 focus-visible:outline-accent @min-[25rem]:gap-1.5 @min-[25rem]:text-sm @min-[55rem]:min-h-10 @min-[55rem]:border @min-[55rem]:border-border @min-[55rem]:bg-surface-elevated @min-[55rem]:px-3 @min-[55rem]:text-base"
        label={
          <>
            {sameMonth ? (
              <span>{`${start.slice(0, -1)}–${rangeEnd}`}</span>
            ) : (
              <span className="flex flex-wrap justify-center">
                <span className="whitespace-nowrap">{start}–</span>
                <span className="whitespace-nowrap">{rangeEnd}</span>
              </span>
            )}
            <ChevronDown
              size={14}
              aria-hidden="true"
              className="shrink-0 text-text-muted"
            />
          </>
        }
      >
        {(close) => (
          <form
            className="grid gap-1 p-1"
            key={week}
            onSubmit={(event) => {
              event.preventDefault();
              const date = new FormData(event.currentTarget).get("date");
              if (typeof date === "string") changeWeek(date);
              close();
            }}
          >
            <input
              type="date"
              aria-label="選擇日期"
              className={fieldClass}
              name="date"
              defaultValue={week}
              min="0001-01-01"
              max="9999-12-31"
              required
            />
            <button type="submit" className={menuButton}>
              前往該週
            </button>
            {firstFullWeek && (
              <button
                type="button"
                aria-label="首個完整課表週"
                className={menuButton}
                onClick={() => {
                  changeWeek(firstFullWeek);
                  close();
                }}
              >
                首個完整課表週
              </button>
            )}
          </form>
        )}
      </ToolbarDisclosure>
      <button
        type="button"
        className={`${weekButton} w-10 px-0`}
        aria-label="下一週"
        onClick={() => changeWeek(shiftDate(week, 7))}
      >
        <ChevronRight size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`${weekButton} bg-transparent px-2.5`}
        onClick={() => changeWeek(today)}
      >
        本週
      </button>
    </div>
  );
}
