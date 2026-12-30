import { expect, test } from "bun:test";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { Window, type HTMLSelectElement } from "happy-dom";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Data, Lesson } from "@/lib/cdf/types";
import { AttendancePage } from "./attendance-hours";
import type { StudentMark } from "./student-roll-call";

const date = "2026-12-07";
const morning = `${date}:English`;
const midday = `${date}:Art`;
const lesson: Lesson = {
  id: morning,
  class_id: "English",
  date,
  subject: "English",
  scheduled_teacher: "T1",
  start: "09:00",
  end: "10:00",
  attendance: { Lee: "出席", Wong: null, Chan: null },
  cancelled: false,
};
const data: Data = {
  students: ["Lee", "Wong", "Chan"].map((name) => ({
    id: name,
    name,
    grade: "P1",
    active: true,
  })),
  teachers: [{ id: "T1", name: "Teacher One", active: true }],
  lessons: [
    lesson,
    {
      ...lesson,
      id: midday,
      class_id: "Art",
      subject: "Art",
      start: "11:00",
      end: "12:00",
      attendance: { Lee: "出席" },
    },
    {
      ...lesson,
      id: `${date}:Cancelled`,
      class_id: "Cancelled",
      subject: "Cancelled",
      start: "14:00",
      end: "15:00",
      attendance: { Lee: null },
      cancelled: true,
    },
  ],
  historical_attendance: [],
  historical_hours: [],
  timetable: [],
};

test("mobile attendance saves each lesson inline, queues changes and keeps students in place", async () => {
  const win = new Window({ url: "https://crew.test" });
  win.happyDOM.setViewport({ width: 375, height: 800 });
  const globals = {
    window: win,
    document: win.document,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const originals = Object.getOwnPropertyDescriptors(globalThis);
  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { value, configurable: true });
  const root = createRoot(win.document.body as unknown as HTMLElement);
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory(),
  });
  const calls: StudentMark[] = [];
  let detailOpens = 0;
  let release!: () => void;
  const firstWrite = new Promise<void>((resolve) => {
    release = resolve;
  });
  let revision = 1;
  let fail = false;
  function Demo() {
    const [current, setCurrent] = useState(data);
    return (
      <RouterContextProvider router={router}>
        <AttendancePage
          data={current}
          week={date}
          today={date}
          canEdit={false}
          onWeek={() => {}}
          onDetail={() => {
            detailOpens++;
          }}
          rollCall={{
            revision,
            async save(expected, day, change) {
              expect(expected).toBe(revision);
              expect(day).toBe(date);
              calls.push(change);
              if (calls.length === 1) await firstWrite;
              if (fail) throw new Error("紀錄已更新");
              setCurrent((previous) => ({
                ...previous,
                lessons: previous.lessons.map((item) =>
                  Object.hasOwn(change.marks, item.id)
                    ? {
                        ...item,
                        attendance: {
                          ...item.attendance,
                          [change.studentId]: change.marks[item.id],
                        },
                      }
                    : item
                ),
              }));
              return ++revision;
            },
          }}
        />
      </RouterContextProvider>
    );
  }
  const list = () => win.document.querySelector('[aria-label="出席紀錄"] ul')!;
  const row = (student: string) =>
    Array.from(list().children).find((item) =>
      item.textContent.includes(student)
    )!;
  const menu = (student: string, time: string) =>
    row(student).querySelector<HTMLSelectElement>(
      `select[aria-label*="${time}"]`
    )!;
  const choose = (student: string, time: string, status: string) =>
    act(async () => {
      const select = menu(student, time);
      select.value = status;
      select.dispatchEvent(new win.Event("change", { bubbles: true }));
    });
  const order = () =>
    Array.from(
      list().children,
      (item) =>
        data.students.find(({ name }) => item.textContent.includes(name))?.id
    );

  try {
    await act(async () => root.render(<Demo />));
    expect(order()).toEqual(["Wong", "Chan", "Lee"]);
    expect(
      list().querySelector("li a, li button, li[role='button']")
    ).toBeNull();
    expect(row("Lee").querySelectorAll("select")).toHaveLength(2);
    expect(row("Lee").textContent).toContain("已取消");
    expect(menu("Lee", "11:00").getAttribute("aria-label")).toMatch(
      /Lee.*11:00.*Teacher One.*出席狀態/
    );
    expect(menu("Wong", "09:00").value).toBe("");
    expect(
      menu("Wong", "09:00")
        .querySelector('option[value="天氣"]')
        ?.hasAttribute("disabled")
    ).toBe(true);
    expect(menu("Lee", "11:00").value).toBe("出席");
    expect(
      win.document.querySelector('table th[scope="row"] a')?.textContent
    ).toBe("Wong");
    expect(win.document.querySelector("table td button")).not.toBeNull();
    await act(async () =>
      row("Lee").dispatchEvent(new win.MouseEvent("click", { bubbles: true }))
    );
    expect(detailOpens).toBe(0);

    await choose("Wong", "09:00", "出席");
    await choose("Chan", "09:00", "缺席");
    expect(calls).toHaveLength(1);
    await act(async () => release());
    expect(calls).toEqual([
      { studentId: "Wong", marks: { [morning]: "出席" } },
      { studentId: "Chan", marks: { [morning]: "缺席" } },
    ]);
    expect(order()).toEqual(["Wong", "Chan", "Lee"]);
    expect(menu("Chan", "09:00").value).toBe("缺席");

    fail = true;
    await choose("Lee", "11:00", "缺席");
    expect(win.document.querySelector('[role="alert"]')?.textContent).toContain(
      "紀錄已更新"
    );
    expect(menu("Lee", "11:00").value).toBe("出席");
    fail = false;
    await choose("Lee", "11:00", "缺席");
    expect(calls.at(-1)).toEqual({
      studentId: "Lee",
      marks: { [midday]: "缺席" },
    });
    expect(menu("Lee", "11:00").value).toBe("缺席");
    expect(menu("Lee", "09:00").value).toBe("出席");
    await choose("Lee", "11:00", "");
    expect(calls.at(-1)).toEqual({
      studentId: "Lee",
      marks: { [midday]: null },
    });
    expect(menu("Lee", "11:00").value).toBe("");
    expect(detailOpens).toBe(0);
  } finally {
    await act(async () => root.unmount());
    for (const key of Object.keys(globals)) {
      if (originals[key])
        Object.defineProperty(globalThis, key, originals[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
    await win.happyDOM.close();
  }
});
