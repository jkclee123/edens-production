"use client";

import { useState } from "react";
import { Input, Select } from "@/components/ui";
import { today } from "@/lib/cdf/engine";
import type { Data, Slot } from "@/lib/cdf/types";
import {
  fieldGrid,
  panel,
  StudentPicker,
  TeacherField,
  TimeFields,
} from "./EditorFields";
import { EditorForm, type SaveState } from "./EditorForm";
import {
  checkTime,
  earliestDate,
  lessonWeekday,
  newClassId,
  retainedDate,
  weekdayOptions,
} from "./editChanges";

export function SlotEditor({
  data,
  value,
  date,
  state,
}: {
  data: Data;
  value?: Slot;
  date?: string;
  state: SaveState;
}) {
  const requestedDate = retainedDate(date ?? today());
  let startDate = requestedDate;
  if (value && requestedDate < value.from) startDate = value.from;
  if (value?.until && requestedDate > value.until) startDate = value.until;
  const [slot, setSlot] = useState<Omit<Slot, "class_id">>({
    subject: value?.subject ?? "",
    day: value?.day ?? lessonWeekday(startDate),
    teacher: value?.teacher ?? "",
    start: value?.start ?? "",
    end: value?.end ?? "",
    from: startDate,
    until: value?.until ?? null,
    students: value?.students ?? [],
  });
  const split = Boolean(value && slot.from !== value.from);
  const visibleUntil = split ? (value?.until ?? null) : slot.until;

  function update(fields: Partial<typeof slot>) {
    setSlot((previous) => ({ ...previous, ...fields }));
  }

  return (
    <EditorForm
      state={state}
      build={() => {
        const subject = slot.subject.trim();
        if (!subject) throw new Error("請輸入科目或課堂名稱。");
        if (visibleUntil && visibleUntil < slot.from)
          throw new Error("結束日期須為生效日期或其後。");
        checkTime(slot.start, slot.end);
        return {
          kind: "slot",
          ...(value && { originalFrom: value.from }),
          value: {
            ...slot,
            class_id: value?.class_id ?? newClassId(data),
            subject,
            until: visibleUntil,
          },
        };
      }}
    >
      <div className={fieldGrid}>
        <Input
          label="科目／課堂名稱"
          value={slot.subject}
          required
          onChange={(event) => update({ subject: event.target.value })}
        />
        <TeacherField
          label="原定教師"
          teachers={data.teachers}
          value={slot.teacher}
          retained={value?.teacher}
          onChange={(teacher) => update({ teacher })}
        />
        <div className="sm:col-span-2">
          <Select
            label="每週上課日"
            value={slot.day}
            onChange={(event) =>
              update({ day: event.target.value as Slot["day"] })
            }
            options={[...weekdayOptions]}
          />
        </div>
        <TimeFields
          start={slot.start}
          end={slot.end}
          onStart={(start) => update({ start })}
          onEnd={(end) => update({ end })}
        />
        <Input
          label="生效日期"
          type="date"
          min={value?.from ?? earliestDate}
          max={value?.until ?? undefined}
          required
          value={slot.from}
          onChange={(event) => update({ from: event.target.value })}
        />
        <Input
          label="結束日期（含當日）"
          type="date"
          min={slot.from || earliestDate}
          value={visibleUntil ?? ""}
          disabled={split}
          onChange={(event) => update({ until: event.target.value || null })}
        />
      </div>
      {value && (
        <p className="text-xs leading-relaxed text-text-muted">
          此版本由 {value.from} 起生效
          {value.until && `，至 ${value.until} 結束`}
          。選擇較後的生效日期會保留之前的安排及原有結束日期。若要修改結束日期，請將生效日期設回{" "}
          {value.from}。已儲存的單日課堂及其他版本需另行更新。
        </p>
      )}
      <fieldset className={panel}>
        <legend className="px-1.5 text-sm font-medium">
          學生名單{" "}
          <span className="font-normal text-text-muted">
            · {slot.students.length} 人
          </span>
        </legend>
        <StudentPicker
          people={data.students}
          selected={slot.students}
          retained={value?.students ?? []}
          onChange={(students) => update({ students })}
        />
      </fieldset>
    </EditorForm>
  );
}
