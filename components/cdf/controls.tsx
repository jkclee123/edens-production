import { ArrowDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import type { Data } from "@/lib/cdf/types";
import {
  dayIndex,
  displayDate,
  isDate,
  monday,
  shiftDate,
  shiftMonth,
  weekdays,
} from "./view-data";

export const actionClass =
  "inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface-elevated px-3 text-sm font-medium text-foreground transition-colors hover:bg-border focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-wait disabled:opacity-60";
export const primaryClass =
  "inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-3 text-sm font-medium text-white transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
export const fieldClass =
  "min-h-9 rounded-lg border border-border bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-accent";
export const panelClass = "min-w-0 rounded-xl border border-border bg-surface";
export const toolbarClass =
  "flex flex-wrap items-center gap-2 border-b border-border px-4 py-3";
export const rowNameClass =
  "font-medium text-foreground hover:text-violet-300 focus-visible:outline-2 focus-visible:outline-accent";
export const linkButtonClass =
  "text-start font-medium text-violet-300 hover:text-white focus-visible:outline-2 focus-visible:outline-accent";

export function SearchField({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <label className="relative min-w-32 flex-1 sm:max-w-64">
      <span className="sr-only">{label}</span>
      <Search
        aria-hidden="true"
        size={15}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-text-muted"
      />
      <input
        type="search"
        autoComplete="off"
        className={`${fieldClass} w-full pl-9`}
        placeholder={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function FilterSelect({
  label,
  options,
  value,
  onChange,
  className = "",
}: {
  label: string;
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <select
      className={`${fieldClass} ${className}`}
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => (
        <option value={option.value} key={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function TeacherFilter({
  teachers,
  value,
  onChange,
  className = "h-9 min-w-0 flex-1 max-sm:h-10 sm:max-w-48",
}: {
  teachers: Data["teachers"];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <FilterSelect
      label="篩選教師"
      className={className}
      value={value}
      onChange={onChange}
      options={[
        { value: "", label: "全部教師" },
        ...teachers
          .filter((teacher) => teacher.active)
          .map(({ id, name }) => ({ value: id, label: name })),
      ]}
    />
  );
}

export function ToolbarDisclosure({
  label,
  labelClass,
  className = "",
  align = "end",
  children,
}: {
  label: ReactNode;
  labelClass: string;
  className?: string;
  align?: "start" | "end";
  children: (close: () => void) => ReactNode;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const element = disclosure.current;
      if (element?.open && !element.contains(event.target as Node)) {
        element.open = false;
      }
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  function close() {
    trigger.current?.focus();
    if (disclosure.current) disclosure.current.open = false;
  }

  return (
    <details
      ref={disclosure}
      className={`relative ${className}`}
      onBlur={(event) => {
        if (
          event.relatedTarget &&
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          event.currentTarget.open = false;
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && event.currentTarget.open) {
          event.stopPropagation();
          close();
        }
      }}
    >
      <summary
        ref={trigger}
        className={`${labelClass} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
      >
        {label}
      </summary>
      <div
        className={`absolute top-full z-30 mt-1.5 min-w-max rounded-lg border border-border bg-surface-elevated p-1 shadow-xl ${align === "start" ? "start-0" : "end-0"}`}
      >
        {children(close)}
      </div>
    </details>
  );
}

export function PeriodControl({
  value,
  onChange,
  today,
  firstFullWeek,
  mobileDay,
}: {
  value: string;
  onChange: (value: string) => void;
  today: string;
  firstFullWeek?: string;
  mobileDay?: { date: string; select: (date: string) => void };
}) {
  const weekly = value.length === 10;
  const unit = weekly ? "週" : "月";
  function update(candidate: string, selectDay = false) {
    if (!isDate(weekly ? candidate : `${candidate}-01`)) return;
    const start = weekly ? monday(candidate) : candidate;
    if (weekly && (!isDate(start) || !isDate(shiftDate(start, 6)))) return;
    if (selectDay) mobileDay?.select(candidate);
    onChange(start);
  }
  function move(offset: number) {
    update(weekly ? shiftDate(value, offset * 7) : shiftMonth(value, offset));
  }

  function picker(date: string, visibility = "", selectDay = false) {
    return (
      <input
        type={weekly ? "date" : "month"}
        className={`${fieldClass} min-w-0 text-center max-sm:w-0 max-sm:flex-1 max-sm:px-1 ${visibility}`}
        value={date}
        min={weekly ? "0001-01-01" : "0001-01"}
        max={weekly ? "9999-12-31" : "9999-12"}
        aria-label={weekly ? "選擇日期" : "選擇月份"}
        onChange={(event) => update(event.target.value, selectDay)}
      />
    );
  }

  return (
    <>
      <div className="flex min-w-0 items-center gap-1.5 max-sm:w-full max-sm:*:h-10">
        <button
          type="button"
          className={`${actionClass} w-10 px-0`}
          onClick={() => move(-1)}
          aria-label={`上一${unit}`}
        >
          <ChevronLeft size={16} aria-hidden="true" />
        </button>
        {picker(value, mobileDay ? "max-md:hidden" : "")}
        {mobileDay && picker(mobileDay.date, "md:hidden", true)}
        <button
          type="button"
          className={`${actionClass} w-10 px-0`}
          onClick={() => move(1)}
          aria-label={`下一${unit}`}
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={actionClass}
          onClick={() => update(weekly ? today : today.slice(0, 7), weekly)}
        >
          本{unit}
        </button>
      </div>
      {firstFullWeek && (
        <button
          type="button"
          className={`${actionClass} max-sm:min-h-10`}
          aria-label="首個完整課表週"
          onClick={() => update(firstFullWeek)}
        >
          <span className="md:hidden">首週</span>
          <span className="hidden md:inline">首個完整課表週</span>
        </button>
      )}
    </>
  );
}

export const statusColors: Record<string, string> = {
  已取消: "bg-rose-950 text-rose-200",
  代課: "bg-emerald-950 text-emerald-200",
  出席: "bg-emerald-950 text-emerald-300",
  缺席: "bg-red-950 text-red-300",
  學生請假: "bg-amber-950 text-amber-300",
  老師請假: "bg-violet-950 text-violet-200",
  假期: "bg-sky-950 text-sky-200",
  天氣: "bg-orange-950 text-orange-200",
};

export function StatusTag({ status }: { status: string | null }) {
  return (
    <span
      className={`inline-block shrink-0 whitespace-nowrap rounded-md px-1.5 py-0.5 text-xs font-medium ${statusColors[status ?? ""] ?? "bg-surface-elevated text-text-muted"}`}
    >
      {status ?? "待記錄"}
    </span>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="px-4 py-8 text-center text-sm text-text-muted">
      {children}
    </p>
  );
}

export function ScrollTable({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="max-h-[70dvh] overflow-auto focus-visible:outline-2 focus-visible:outline-accent"
    >
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">{label}</caption>
        {children}
      </table>
    </div>
  );
}

export function dateTone(date: string, today: string) {
  if (date === today) return "bg-violet-950/60";
  return dayIndex(date) >= 5 ? "bg-surface-elevated/60" : "";
}

export function DayColumns({
  dates,
  today,
  sort,
}: {
  dates: string[];
  today: string;
  sort?: { date?: string; selectedDate?: string; onDate: (date: string) => void };
}) {
  return dates.map((date) => {
    const selected = sort?.date === date;
    const teacherSorted = sort?.selectedDate === date;
    const label = (
      <time dateTime={date}>
        {Number(date.slice(8))}{" "}
        <span className="text-xs font-normal text-text-muted">
          {weekdays[dayIndex(date)]}
        </span>
      </time>
    );
    return (
      <th
        key={date}
        scope="col"
        aria-current={date === today ? "date" : undefined}
        aria-sort={selected ? "other" : undefined}
        className={`sticky top-0 z-10 min-w-11 border-r border-b border-border bg-surface text-center text-sm font-semibold ${sort ? "p-0" : "px-2 py-2"} ${date === today ? "text-violet-300" : ""}`}
      >
        {sort ? (
          <button
            type="button"
            aria-label={`${displayDate(date, true)}按教師姓名 A–Z 排序，每位教師的待記錄學生優先`}
            aria-pressed={teacherSorted}
            aria-description={
              selected && !teacherSorted
                ? "目前按這天排序，待記錄學生優先"
                : undefined
            }
            className={`flex min-h-10 w-full items-center justify-center gap-1 px-2 py-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${selected ? "bg-violet-950 text-violet-200" : "hover:bg-surface-elevated"}`}
            onClick={() => sort.onDate(date)}
          >
            {label}
            {selected && <ArrowDown size={14} aria-hidden="true" />}
          </button>
        ) : (
          label
        )}
      </th>
    );
  });
}
