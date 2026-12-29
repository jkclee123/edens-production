import { expect, test } from "bun:test";
import {
  Window,
  type HTMLButtonElement,
  type HTMLSelectElement,
} from "happy-dom";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Data, Lesson } from "@/lib/cdf/types";
import { DetailDialog } from "./details";
import type { StudentMark } from "./student-roll-call";

const date = "2026-12-07";
function lesson(
  subject: string,
  attendance: Lesson["attendance"],
  overrides: Partial<Lesson> = {}
): Lesson {
  return {
    id: date + ":" + subject,
    class_id: subject,
    date,
    subject,
    scheduled_teacher: "T1",
    start: "09:00",
    end: "10:00",
    attendance,
    cancelled: false,
    ...overrides,
  };
}
const data: Data = {
  students: ["Lee", "Wong", "Chan", "Yip"].map((name) => ({
    id: name,
    name,
    grade: "P1",
    active: true,
  })),
  teachers: ["T1", "T2"].map((id) => ({ id, name: id, active: true })),
  lessons: [
    lesson("English", { Lee: "出席", Wong: null, Chan: null }),
    lesson("Art", { Wong: null }, { start: "11:00", end: "12:00" }),
    lesson("Leave", { Wong: "學生請假" }),
    lesson("Other", { Wong: null }, { scheduled_teacher: "T2" }),
    lesson("Cancelled", { Wong: null }, { cancelled: true }),
    lesson("History", { Wong: null, Yip: null }),
    lesson("Weather", { Wong: null, Lee: "天氣" }),
    lesson("Absent", { Wong: null, Lee: "老師請假" }),
  ],
  historical_attendance: [
    { date, attendance: { Yip: "老師請假" }, absent_teachers: { Yip: "T1" } },
  ],
  historical_hours: [],
  timetable: [],
};

test("student roll call keeps rows stable, queues rapid taps, undoes a group and allows individual corrections", async () => {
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
  const calls: StudentMark[] = [];
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  let revision = 1;
  let fail = false;
  function Demo() {
    const [current, setCurrent] = useState(data);
    return (
      <DetailDialog
        data={current}
        target={{ kind: "day", date, teacherId: "T1" }}
        onClose={() => {}}
        onEdit={() => {}}
        rollCall={{
          revision,
          async save(expected, day, change) {
            expect(expected).toBe(revision);
            expect(day).toBe(date);
            calls.push(change);
            await wait;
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
    );
  }
  const page = win.document.body;
  const button = (name: string) =>
    page.querySelector<HTMLButtonElement>(`button[aria-label^="${name}"]`)!;
  const bulk = () =>
    page.querySelector<HTMLSelectElement>(
      'select[aria-label^="Wong 全部標記"]'
    )!;
  const chooseAll = (status: string) =>
    act(async () => {
      const menu = bulk();
      menu.value = status;
      menu.dispatchEvent(new win.Event("change", { bubbles: true }));
    });
  const order = () =>
    Array.from(page.querySelectorAll("h3"), (e) => e.textContent.trim());
  try {
    await act(async () => root.render(<Demo />));
    expect(order()).toEqual(["Wong P1", "Chan P1", "Lee P1", "Yip P1"]);
    expect(page.textContent).toContain("1 / 3 已點名");
    expect(page.textContent).not.toContain("Other");
    await act(async () => button("Chan 09:00 English").click());
    expect(Array.from(bulk().options, (option) => option.value)).toEqual([
      "",
      "出席",
      "缺席",
      "學生請假",
      "老師請假",
      "假期",
      "天氣",
    ]);
    // English already has a present classmate, so a class-wide closure is invalid.
    expect(
      bulk().querySelector('option[value="天氣"]')?.hasAttribute("disabled")
    ).toBe(true);
    await chooseAll("出席");
    expect(calls).toHaveLength(1);
    expect(page.querySelector("input")?.disabled).toBe(true);
    await act(async () => release());
    expect(calls).toEqual([
      { studentId: "Chan", marks: { [date + ":English"]: "出席" } },
      {
        studentId: "Wong",
        marks: { [date + ":Art"]: "出席", [date + ":English"]: "出席" },
      },
    ]);
    expect(order()).toEqual(["Wong P1", "Chan P1", "Lee P1", "Yip P1"]);
    expect(page.textContent).toContain("3 / 3 已點名");
    await act(async () =>
      page.querySelector<HTMLButtonElement>('[role="status"] button')!.click()
    );
    expect(calls[2]).toEqual({
      studentId: "Wong",
      marks: { [date + ":Art"]: null, [date + ":English"]: null },
    });
    expect(page.textContent).toContain("2 / 3 已點名");
    const select = page.querySelector<HTMLSelectElement>(
      'select[aria-label^="Chan 09:00 English"]'
    )!;
    await act(async () => {
      select.value = "缺席";
      select.dispatchEvent(new win.Event("change", { bubbles: true }));
    });
    expect(calls[3]).toEqual({
      studentId: "Chan",
      marks: { [date + ":English"]: "缺席" },
    });
    fail = true;
    await chooseAll("缺席");
    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      "紀錄已更新"
    );
    expect(page.textContent).toContain("2 / 3 已點名");
    expect(bulk().value).toBe("");
    fail = false;
    await chooseAll("學生請假");
    expect(calls.at(-1)).toEqual({
      studentId: "Wong",
      marks: { [date + ":Art"]: "學生請假", [date + ":English"]: "學生請假" },
    });
    expect(page.textContent).toContain("3 / 3 已點名");
    await act(async () =>
      page
        .querySelector<HTMLButtonElement>('button[aria-pressed="false"]')!
        .click()
    );
    expect(page.textContent).toContain("記錄出席");
    expect(page.textContent).not.toContain("Other");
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
