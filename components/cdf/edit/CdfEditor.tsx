"use client";

import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui";
import type {
  Change,
  Data,
  Lesson,
  Slot,
  Student,
  Teacher,
} from "@/lib/cdf/types";
import type { SaveState } from "./EditorForm";
import { LessonEditor } from "./LessonEditor";
import { StudentEditor, TeacherEditor } from "./PeopleEditor";
import { SlotEditor } from "./SlotEditor";

export type EditTarget =
  | { kind: "student"; value?: Student }
  | { kind: "teacher"; value?: Teacher }
  | { kind: "slot"; value?: Slot; date?: string }
  | { kind: "attendance"; value: Lesson }
  | { kind: "lesson"; value?: Lesson; date?: string };

type EditorProps = {
  data: Data;
  target: EditTarget;
  onClose: () => void;
  onSave: (change: Change) => Promise<void>;
};

function editorKey(target: EditTarget) {
  switch (target.kind) {
    case "slot":
      return [
        target.kind,
        target.value?.class_id,
        target.value?.from,
        target.date,
      ].join(":");
    case "lesson":
      return [target.kind, target.value?.id, target.date].join(":");
    default:
      return [target.kind, target.value?.id].join(":");
  }
}

function editorTitle(target: EditTarget) {
  switch (target.kind) {
    case "student":
      return target.value ? "編輯學生" : "新增學生";
    case "teacher":
      return target.value ? "編輯教師" : "新增教師";
    case "slot":
      return target.value ? "編輯固定課堂" : "新增固定課堂";
    case "lesson":
      return target.value ? "編輯單日課堂" : "新增單次課堂";
    case "attendance":
      return "記錄出席";
  }
}

export function CdfEditor(props: EditorProps) {
  return <EditorDialog key={editorKey(props.target)} {...props} />;
}

function EditorDialog({ data, target, onClose, onSave }: EditorProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const locked = useRef(false);
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const opener = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    element.showModal();
    document.body.style.overflow = "hidden";
    heading.current?.focus({ preventScroll: true });
    return () => {
      element.close();
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
    };
  }, []);

  async function submit(build: () => Change) {
    if (locked.current) return;
    locked.current = true;
    setError("");
    try {
      const change = build();
      setBusy(true);
      await onSave(change);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "暫時無法儲存，請再試一次。"
      );
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function close() {
    if (!locked.current) onClose();
  }

  const state: SaveState = {
    busy,
    error,
    onClose: close,
    clearError: () => setError(""),
    submit: (build) => void submit(build),
  };
  const attendanceOnly = target.kind === "attendance";
  const info =
    target.kind === "lesson" || target.kind === "slot" || attendanceOnly
      ? target.value?.subject
      : target.value?.name;
  const title = (
    <h2
      ref={heading}
      tabIndex={-1}
      id={titleId}
      className={
        attendanceOnly
          ? "sr-only"
          : "flex flex-wrap items-baseline gap-x-2 text-lg font-semibold outline-none"
      }
    >
      {editorTitle(target)}
      {info && (
        <span className="text-xs font-normal text-text-muted">{info}</span>
      )}
    </h2>
  );

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      className={`fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(42rem,calc(100%-2rem))] max-w-none overflow-hidden rounded-2xl border border-border bg-surface text-foreground shadow-2xl backdrop:bg-background/80 backdrop:backdrop-blur-sm open:flex open:flex-col ${attendanceOnly ? "" : "max-sm:bottom-0 max-sm:m-0 max-sm:mt-auto max-sm:max-h-[calc(100dvh-1rem)] max-sm:w-full max-sm:rounded-b-none"}`}
    >
      {attendanceOnly ? (
        title
      ) : (
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6 sm:py-4">
          {title}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="關閉編輯視窗"
            disabled={busy}
            onClick={close}
          >
            <X aria-hidden="true" className="size-5" />
          </Button>
        </header>
      )}
      {target.kind === "student" && (
        <StudentEditor person={target.value} data={data} state={state} />
      )}
      {target.kind === "teacher" && (
        <TeacherEditor person={target.value} data={data} state={state} />
      )}
      {target.kind === "slot" && (
        <SlotEditor
          value={target.value}
          date={target.date}
          data={data}
          state={state}
        />
      )}
      {target.kind === "lesson" && (
        <LessonEditor
          value={target.value}
          date={target.date}
          data={data}
          state={state}
        />
      )}
      {attendanceOnly && (
        <LessonEditor
          value={target.value}
          data={data}
          state={state}
          attendanceOnly
        />
      )}
    </dialog>
  );
}
