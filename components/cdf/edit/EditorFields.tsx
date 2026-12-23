"use client";

import { useId, type ReactNode } from "react";
import { Input, Select } from "@/components/ui";
import type { Student, Teacher } from "@/lib/cdf/types";

export const fieldGrid = "grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2";
export const panel =
  "min-w-0 rounded-xl border border-border bg-background/35 p-3 sm:p-4";

export function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-10 min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-sm hover:bg-surface-elevated has-focus-visible:ring-2 has-focus-visible:ring-accent">
      <input
        className="size-4 shrink-0 accent-accent"
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </label>
  );
}

export function TimeFields({
  start,
  end,
  onStart,
  onEnd,
}: {
  start: string;
  end: string;
  onStart: (value: string) => void;
  onEnd: (value: string) => void;
}) {
  return (
    <>
      <Input
        label="開始時間"
        type="time"
        required
        value={start}
        onChange={(event) => onStart(event.target.value)}
      />
      <Input
        label="結束時間"
        type="time"
        required
        value={end}
        onChange={(event) => onEnd(event.target.value)}
      />
    </>
  );
}

export function TeacherField({
  label,
  teachers,
  value,
  onChange,
  none,
  retained,
}: {
  label: string;
  teachers: Teacher[];
  value: string;
  onChange: (value: string) => void;
  none?: string;
  retained?: string | null;
}) {
  const options = teachers
    .filter(
      (teacher) =>
        teacher.active || teacher.id === value || teacher.id === retained
    )
    .map((teacher) => ({
      value: teacher.id,
      label: teacher.active ? teacher.name : `${teacher.name}（停用）`,
    }));
  return (
    <Select
      label={label}
      value={value}
      required={!none}
      placeholder={none ? undefined : "選擇教師"}
      onChange={(event) => onChange(event.target.value)}
      options={none ? [{ value: "", label: none }, ...options] : options}
    />
  );
}

export function StudentPicker({
  people,
  selected,
  retained,
  onChange,
}: {
  people: Student[];
  selected: string[];
  retained: string[];
  onChange: (value: string[]) => void;
}) {
  const available = people.filter(
    (person) =>
      person.active ||
      retained.includes(person.id) ||
      selected.includes(person.id)
  );
  if (!available.length)
    return <p className="text-sm text-text-muted">名冊沒有可選的學生。</p>;
  return (
    <div className="grid min-w-0 grid-cols-1 gap-x-3 sm:grid-cols-2">
      {available.map((person) => (
        <Check
          key={person.id}
          checked={selected.includes(person.id)}
          onChange={(checked) =>
            onChange(
              checked
                ? [...selected, person.id]
                : selected.filter((id) => id !== person.id)
            )
          }
        >
          {person.name}{" "}
          {(person.grade || !person.active) && (
            <span className="text-xs text-text-muted">
              {[person.grade, !person.active && "停用"]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </Check>
      ))}
    </div>
  );
}

export function Notes({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        備註
      </label>
      <textarea
        id={id}
        className="input min-h-24 resize-y"
        rows={3}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
