"use client";

import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { Button, Select } from "@/components/ui";
import type { internal } from "@/convex/_generated/api";

type Assignments = FunctionReturnType<typeof internal.cdfAssignments.list>;
type Teacher = Assignments["teachers"][number];
type Account = Assignments["users"][number];

async function responseError(response: Response) {
  const result = await response.json().catch(() => null);
  return result?.error || "暫時未能處理教師連結，請稍後再試。";
}

function AssignmentRow({
  teacher,
  users,
  current,
  busy,
  onSave,
}: {
  teacher: Teacher;
  users: Account[];
  current: Account | undefined;
  busy: boolean;
  onSave: (userId: string | null) => void;
}) {
  const [selected, setSelected] = useState<string>(current?.id ?? "");
  const selection = users.find(({ id }) => id === selected)?.id ?? "";
  return (
    <li className="py-4">
      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] sm:items-center"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && selection && selection !== current?.id)
            onSave(selection);
        }}
      >
        <div className="min-w-0">
          <h3 className="font-medium text-foreground">
            {teacher.name}{" "}
            <span className="text-xs text-text-muted">{teacher.id}</span>
          </h3>
          <p className="break-words text-sm text-text-muted">
            {current
              ? `${current.name}（${current.email}）`
              : (teacher.assignedEmail ?? "尚未連結")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="min-w-44 flex-1">
            <Select
              aria-label={`${teacher.name}（${teacher.id}）的 Eden 帳戶`}
              placeholder="選擇 Eden 帳戶"
              options={users.map(({ id, name, email }) => ({
                value: id,
                label: `${name}（${email}）`,
              }))}
              value={selection}
              onChange={(event) => setSelected(event.target.value)}
              disabled={busy || users.length === 0}
            />
          </div>
          <Button
            type="submit"
            aria-label={`儲存 ${teacher.name}（${teacher.id}）的連結`}
            disabled={busy || !selection || selection === current?.id}
          >
            儲存
          </Button>
          {teacher.assignedEmail && (
            <Button
              type="button"
              variant="secondary"
              aria-label={`解除 ${teacher.name}（${teacher.id}）的連結`}
              disabled={busy}
              onClick={() => onSave(null)}
            >
              解除連結
            </Button>
          )}
        </div>
      </form>
    </li>
  );
}

export function CdfTeacherAssignments() {
  const [assignments, setAssignments] = useState<Assignments | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/cdf?operation=assignments", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          setError(await responseError(response));
          return;
        }
        setAssignments(await response.json());
      } catch {
        if (!controller.signal.aborted) {
          setError("無法載入教師連結，請稍後再試。");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [refresh]);

  function reload() {
    setAssignments(null);
    setLoading(true);
    setRefresh((value) => value + 1);
  }

  async function save(teacher: Teacher, userId: string | null) {
    if (!assignments || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/cdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: "assignTeacher",
          revision: assignments.revision,
          teacherId: teacher.id,
          userId,
        }),
      });
      if (!response.ok) {
        if (response.status === 409) {
          setError("教師連結已變更，請查看最新資料後再儲存。");
          reload();
          return;
        }
        if (response.status === 401 || response.status === 403)
          setAssignments(null);
        setError(await responseError(response));
        return;
      }
      const { revision } = await response.json();
      const assignedEmail =
        assignments.users.find(({ id }) => id === userId)?.normalizedEmail ??
        null;
      setAssignments({
        ...assignments,
        revision,
        teachers: assignments.teachers.map((entry) =>
          entry.id === teacher.id ? { ...entry, assignedEmail } : entry
        ),
      });
      setNotice(
        userId
          ? `已儲存 ${teacher.name} 的教師連結。`
          : `已解除 ${teacher.name} 的教師連結。`
      );
    } catch {
      setError("無法儲存教師連結，請稍後再試。");
    } finally {
      setBusy(false);
    }
  }

  const usedEmails = new Set(
    assignments?.teachers.map(({ assignedEmail }) => assignedEmail)
  );
  return (
    <section
      className="rounded-lg border border-border bg-surface-elevated p-6"
      aria-label="CDF 教師連結"
    >
      <h2 className="text-lg font-semibold text-foreground">CDF 教師連結</h2>
      <p className="mb-2 text-sm text-text-muted">
        將一個 Eden 帳戶連結至一位教師，讓該帳戶可查看該教師的課務紀錄。
      </p>
      {error && (
        <p role="alert" className="my-3 text-sm text-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="my-3 text-sm text-foreground">
          {notice}
        </p>
      )}
      {loading && (
        <p role="status" className="text-sm text-text-muted">
          正在載入教師連結…
        </p>
      )}
      {!loading && !assignments && (
        <Button
          type="button"
          size="sm"
          onClick={() => {
            setError("");
            reload();
          }}
        >
          重新載入
        </Button>
      )}
      {assignments?.teachers.length === 0 && (
        <p className="text-sm text-text-muted">尚未有 CDF 教師紀錄。</p>
      )}
      {assignments && assignments.teachers.length > 0 && (
        <ul className="divide-y divide-border">
          {assignments.teachers.map((teacher) => (
            <AssignmentRow
              key={`${teacher.id}:${teacher.assignedEmail ?? ""}`}
              teacher={teacher}
              users={assignments.users.filter(
                ({ normalizedEmail }) =>
                  normalizedEmail === teacher.assignedEmail ||
                  !usedEmails.has(normalizedEmail)
              )}
              current={assignments.users.find(
                ({ normalizedEmail }) =>
                  normalizedEmail === teacher.assignedEmail
              )}
              busy={busy}
              onSave={(userId) => void save(teacher, userId)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
