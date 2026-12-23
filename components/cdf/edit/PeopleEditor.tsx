"use client";

import { useState } from "react";
import { Input, Select } from "@/components/ui";
import { today } from "@/lib/cdf/engine";
import type { Data, Slot, Student, Teacher } from "@/lib/cdf/types";
import { Check, fieldGrid, panel } from "./EditorFields";
import { EditorForm, type SaveState } from "./EditorForm";
import { earliestDate, nextId, slotEdits, weekdayOptions } from "./editChanges";

function checkName(name: string) {
  const value = name.trim();
  if (!value) throw new Error("請輸入姓名。");
  return value;
}

export function TeacherEditor({
  data,
  person,
  state,
}: {
  data: Data;
  person?: Teacher;
  state: SaveState;
}) {
  const [name, setName] = useState(person?.name ?? "");
  const [active, setActive] = useState(person?.active ?? true);
  const id =
    person?.id ??
    nextId(
      "T",
      data.teachers.map((teacher) => teacher.id)
    );

  return (
    <EditorForm
      state={state}
      build={() => ({
        kind: "teacher",
        value: { ...person, id, name: checkName(name), active },
      })}
    >
      <Input
        label="姓名"
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <Check checked={active} onChange={setActive}>
        啟用教師
      </Check>
      {person?.active && !active && (
        <p className="text-sm text-text-muted">
          如需結束往後的授課安排，請另行更新固定課堂。
        </p>
      )}
    </EditorForm>
  );
}

export function StudentEditor({
  data,
  person,
  state,
}: {
  data: Data;
  person?: Student;
  state: SaveState;
}) {
  const [name, setName] = useState(person?.name ?? "");
  const [grade, setGrade] = useState(person?.grade ?? "");
  const [active, setActive] = useState(person?.active ?? true);
  const [mode, setMode] = useState("profile");
  const id =
    person?.id ??
    nextId(
      "S",
      data.students.map((student) => student.id)
    );

  const picker = person && (
    <Select
      label="編輯項目"
      value={mode}
      onChange={(event) => {
        setMode(event.target.value);
        state.clearError();
      }}
      options={[
        { value: "profile", label: "名冊資料" },
        { value: "schedule", label: "固定課堂安排" },
      ]}
    />
  );

  if (mode === "schedule" && person) {
    return (
      <EnrollmentEditor
        data={data}
        person={person}
        picker={picker}
        state={state}
      />
    );
  }

  return (
    <EditorForm
      state={state}
      build={() => ({
        kind: "student",
        value: {
          ...(!person && { original_schedule: {} }),
          ...person,
          id,
          name: checkName(name),
          grade: grade.trim(),
          active,
        },
      })}
    >
      {picker}
      <div className={fieldGrid}>
        <Input
          label="姓名"
          required
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Input
          label="年級"
          value={grade}
          onChange={(event) => setGrade(event.target.value)}
        />
      </div>
      <Check checked={active} onChange={setActive}>
        啟用學生
      </Check>
      {!person && (
        <p className="text-sm text-text-muted">
          儲存後可在學生的固定課堂安排選擇入班日期。
        </p>
      )}
      {person?.active && !active && (
        <p className="text-sm text-text-muted">
          如需退出固定課堂，請另行更新往後的課堂安排。
        </p>
      )}
    </EditorForm>
  );
}

function EnrollmentEditor({
  data,
  person,
  picker,
  state,
}: {
  data: Data;
  person: Student;
  picker: React.ReactNode;
  state: SaveState;
}) {
  const [date, setDate] = useState(today);
  const [action, setAction] = useState("enroll");
  const [sourceId, setSourceId] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const slots = data.timetable.filter(
    (slot) =>
      date && slot.from <= date && (slot.until === null || date <= slot.until)
  );
  const sources = slots.filter((slot) => slot.students.includes(person.id));
  const destinations = slots.filter(
    (slot) => !slot.students.includes(person.id)
  );
  const source =
    action === "enroll"
      ? undefined
      : sources.find((slot) => slot.class_id === sourceId);
  const destination =
    action === "withdraw"
      ? undefined
      : destinations.find((slot) => slot.class_id === destinationId);
  const ready =
    (action === "enroll" || source) && (action === "withdraw" || destination);

  function options(items: Slot[]) {
    return items.map((slot) => ({
      value: slot.class_id,
      label: `${weekdayOptions.find((day) => day.value === slot.day)?.label} ${slot.start} ${slot.subject} · ${data.teachers.find((teacher) => teacher.id === slot.teacher)?.name ?? slot.teacher}（${slot.class_id}）`,
    }));
  }

  return (
    <EditorForm
      state={state}
      disabled={!ready}
      saveLabel="儲存課堂安排"
      build={() => {
        if (!ready) throw new Error("請選擇要變更的課堂。");
        return slotEdits(date, person.id, source, destination);
      }}
    >
      {picker}
      <div className={fieldGrid}>
        <Select
          label="變更"
          value={action}
          onChange={(event) => setAction(event.target.value)}
          options={[
            { value: "enroll", label: "加入課堂" },
            { value: "transfer", label: "固定調班" },
            { value: "withdraw", label: "退出課堂" },
          ]}
        />
        <Input
          label="生效日期"
          type="date"
          min={earliestDate}
          required
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </div>
      <div className={`${panel} space-y-4`}>
        {action !== "enroll" && (
          <Select
            label="原本課堂"
            placeholder={
              sources.length ? "選擇原本課堂" : "此日期沒有已加入的課堂"
            }
            required
            value={source?.class_id ?? ""}
            onChange={(event) => setSourceId(event.target.value)}
            options={options(sources)}
          />
        )}
        {action !== "withdraw" && (
          <Select
            label="加入課堂"
            placeholder={
              destinations.length ? "選擇加入課堂" : "此日期沒有可加入的課堂"
            }
            required
            value={destination?.class_id ?? ""}
            onChange={(event) => setDestinationId(event.target.value)}
            options={options(destinations)}
          />
        )}
        <p className="text-xs leading-relaxed text-text-muted">
          變更適用於生效日期當時的課表版本。已儲存的單日課堂及較後生效的課表版本需另行更新。
        </p>
      </div>
    </EditorForm>
  );
}
