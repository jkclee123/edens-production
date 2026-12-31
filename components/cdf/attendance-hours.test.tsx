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

async function withAttendance(
  viewport: number,
  fixture: Data,
  check: (page: {
    win: Window;
    calls: { day: string; mark: StudentMark }[];
    release: () => void;
    setFailure: (fail: boolean) => void;
    detailOpens: () => number;
  }) => Promise<void>
) {
  const win = new Window({ url: "https://crew.test" });
  win.happyDOM.setViewport({ width: viewport, height: 800 });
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
  const calls: { day: string; mark: StudentMark }[] = [];
  let detailOpens = 0;
  let release!: () => void;
  const firstWrite = new Promise<void>((resolve) => {
    release = resolve;
  });
  let revision = 1;
  let fail = false;
  function Demo() {
    const [current, setCurrent] = useState(fixture);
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
              calls.push({ day, mark: change });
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
  try {
    await act(async () => root.render(<Demo />));
    await check({
      win,
      calls,
      release,
      setFailure: (value) => {
        fail = value;
      },
      detailOpens: () => detailOpens,
    });
  } finally {
    await act(async () => root.unmount());
    for (const key of Object.keys(globals)) {
      if (originals[key])
        Object.defineProperty(globalThis, key, originals[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
    await win.happyDOM.close();
  }
}

function changeMark(win: Window, select: HTMLSelectElement, status: string) {
  return act(async () => {
    select.value = status;
    select.dispatchEvent(new win.Event("change", { bubbles: true }));
  });
}

test("mobile attendance saves each lesson inline, queues changes and keeps students in place", async () => {
  await withAttendance(
    375,
    data,
    async ({ win, calls, release, setFailure, detailOpens }) => {
      const list = () =>
        win.document.querySelector('[aria-label="出席紀錄"] ul')!;
      const row = (student: string) =>
        Array.from(list().children).find((item) =>
          item.textContent.includes(student)
        )!;
      const menu = (student: string, time: string) =>
        row(student).querySelector<HTMLSelectElement>(
          `select[aria-label*="${time}"]`
        )!;
      const order = () =>
        Array.from(
          list().children,
          (item) =>
            data.students.find(({ name }) => item.textContent.includes(name))
              ?.id
        );

      expect(order()).toEqual(["Wong", "Chan", "Lee"]);
      expect(row("Wong").textContent).toContain("09:00 · P1 · Teacher One");
      expect(
        Array.from(
          row("Lee").querySelectorAll("time"),
          (time) => time.textContent
        )
      ).toEqual(["09:00", "11:00", "14:00"]);
      expect(row("Lee").textContent).toContain("Art");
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
      await act(async () =>
        row("Lee").dispatchEvent(new win.MouseEvent("click", { bubbles: true }))
      );
      expect(detailOpens()).toBe(0);

      await changeMark(win, menu("Wong", "09:00"), "出席");
      await changeMark(win, menu("Chan", "09:00"), "缺席");
      expect(calls).toHaveLength(1);
      await act(async () => release());
      expect(calls).toEqual([
        {
          day: date,
          mark: { studentId: "Wong", marks: { [morning]: "出席" } },
        },
        {
          day: date,
          mark: { studentId: "Chan", marks: { [morning]: "缺席" } },
        },
      ]);
      expect(order()).toEqual(["Wong", "Chan", "Lee"]);
      expect(menu("Chan", "09:00").value).toBe("缺席");

      setFailure(true);
      await changeMark(win, menu("Lee", "11:00"), "缺席");
      expect(
        win.document.querySelector('[role="alert"]')?.textContent
      ).toContain("紀錄已更新");
      expect(menu("Lee", "11:00").value).toBe("出席");
      setFailure(false);
      await changeMark(win, menu("Lee", "11:00"), "缺席");
      expect(calls.at(-1)?.mark).toEqual({
        studentId: "Lee",
        marks: { [midday]: "缺席" },
      });
      expect(menu("Lee", "11:00").value).toBe("缺席");
      expect(menu("Lee", "09:00").value).toBe("出席");
      await changeMark(win, menu("Lee", "11:00"), "");
      expect(calls.at(-1)?.mark).toEqual({
        studentId: "Lee",
        marks: { [midday]: null },
      });
      expect(menu("Lee", "11:00").value).toBe("");
      expect(detailOpens()).toBe(0);
    }
  );
});

test("desktop attendance saves the edited date and lesson and keeps the table order", async () => {
  const nextDate = "2026-12-08";
  const nextLesson: Lesson = {
    ...lesson,
    id: `${nextDate}:English`,
    date: nextDate,
    attendance: { Lee: "出席", Chan: null },
  };
  const fixture = { ...data, lessons: [...data.lessons, nextLesson] };
  await withAttendance(
    1280,
    fixture,
    async ({ win, calls, release, setFailure, detailOpens }) => {
      const table = () => win.document.querySelector("table tbody")!;
      const rows = () => Array.from(table().querySelectorAll("tr"));
      const order = () =>
        rows().map((item) => item.querySelector("th p")?.textContent);
      const row = (student: string) =>
        rows().find((item) =>
          item.querySelector("th")?.textContent.includes(student)
        )!;
      const menu = (student: string, day: string, time: string) =>
        row(student).querySelector<HTMLSelectElement>(
          `select[aria-label*="${day}"][aria-label*="${time}"]`
        )!;

      const openingOrder = order();
      expect(openingOrder).toEqual(["Wong", "Chan", "Lee"]);
      expect(table().querySelector("a, button, [role='button']")).toBeNull();
      const monday = row("Lee").querySelector("td")!;
      expect(row("Wong").querySelector("td")?.textContent).toContain(
        "09:00 · Teacher One"
      );
      expect(
        Array.from(monday.querySelectorAll("time"), (time) => time.textContent)
      ).toEqual(["09:00", "11:00", "14:00"]);
      expect(monday.textContent).toContain("Art");
      expect(monday.querySelectorAll("select")).toHaveLength(2);
      expect(monday.textContent).toContain("已取消");
      expect(monday.textContent).toContain("Teacher One");
      expect(
        menu("Lee", "12月8日", "09:00").getAttribute("aria-label")
      ).toMatch(/Lee.*12月8日.*09:00.*English.*Teacher One.*出席狀態/);
      await act(async () =>
        monday.dispatchEvent(new win.MouseEvent("click", { bubbles: true }))
      );
      expect(detailOpens()).toBe(0);

      await changeMark(win, menu("Lee", "12月8日", "09:00"), "學生請假");
      expect(menu("Lee", "12月8日", "09:00").disabled).toBe(true);
      expect(menu("Lee", "12月7日", "11:00").disabled).toBe(false);
      await changeMark(win, menu("Lee", "12月7日", "11:00"), "缺席");
      await changeMark(win, menu("Wong", "12月7日", "09:00"), "出席");
      expect(calls).toEqual([
        {
          day: nextDate,
          mark: { studentId: "Lee", marks: { [nextLesson.id]: "學生請假" } },
        },
      ]);
      await act(async () => release());
      expect(calls.slice(1)).toEqual([
        { day: date, mark: { studentId: "Lee", marks: { [midday]: "缺席" } } },
        {
          day: date,
          mark: { studentId: "Wong", marks: { [morning]: "出席" } },
        },
      ]);
      expect(menu("Lee", "12月8日", "09:00").value).toBe("學生請假");
      expect(menu("Lee", "12月7日", "09:00").value).toBe("出席");
      expect(menu("Lee", "12月7日", "11:00").value).toBe("缺席");
      expect(order()).toEqual(openingOrder);

      setFailure(true);
      await changeMark(win, menu("Lee", "12月7日", "11:00"), "出席");
      expect(
        win.document.querySelector('[role="alert"]')?.textContent
      ).toContain("紀錄已更新");
      expect(menu("Lee", "12月7日", "11:00").value).toBe("缺席");
      expect(menu("Lee", "12月7日", "11:00").disabled).toBe(false);
      setFailure(false);
      await changeMark(win, menu("Lee", "12月7日", "11:00"), "");
      expect(calls.at(-1)).toEqual({
        day: date,
        mark: { studentId: "Lee", marks: { [midday]: null } },
      });
      expect(menu("Lee", "12月7日", "11:00").value).toBe("");
      expect(menu("Lee", "12月7日", "09:00").value).toBe("出席");
      expect(order()).toEqual(openingOrder);
      expect(detailOpens()).toBe(0);

      const sortNextDate = win.document.querySelector(
        'thead button[aria-label^="2026年12月8日"]'
      )!;
      await act(async () =>
        sortNextDate.dispatchEvent(
          new win.MouseEvent("click", { bubbles: true })
        )
      );
      expect(sortNextDate.getAttribute("aria-pressed")).toBe("true");
      expect(order()).toEqual(["Chan", "Lee", "Wong"]);
    }
  );
});
