
import { useEffect, useState } from "react";
import { Button, Select } from "@/components/ui";
type Teacher = { id: string; name: string; active: boolean };
type Account = { id: string; name: string; email: string; isOwner: boolean; canEdit: boolean; teacherId: string | null };
type Assignments = { revision: number; users: Account[]; teachers: Teacher[] };
type Access = {kind: "unlinked"} | {kind: "editor"} | {kind: "teacher"; teacherId: string};

async function responseError(response: Response) {
  const result = await response.json().catch(() => null) as {error?:string} | null;
  return result?.error || "暫時未能處理 CDF 存取權限，請稍後再試。";
}

export function AccountAccessRow({
  account,
  teachers,
  busy,
  onSave,
}: {
  account: Account;
  teachers: Teacher[];
  busy: boolean;
  onSave: (access: Access) => void;
}) {
  const current = account.canEdit
    ? "editor"
    : account.teacherId
      ? `teacher:${account.teacherId}`
      : "unlinked";
  const [selected, setSelected] = useState(current);
  const options = [
    { value: "unlinked", label: "無存取權限" },
    { value: "editor", label: "CDF 編輯者" },
    ...teachers
      .filter(({ active }) => active)
      .map(({ id, name }) => ({
        value: `teacher:${id}`,
        label: `${name}（${id}）`,
      })),
  ];
  // Keep a historical link visible outside the list of available choices.
  const unavailable = !options.some(({ value }) => value === current);
  const linked = teachers.find(({ id }) => id === account.teacherId);
  const selection = options.some(({ value }) => value === selected)
    ? selected
    : current;
  const canSave = !busy && selection !== current && !account.isOwner;
  return (
    <li className="py-4">
      <form
        className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] sm:items-center"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canSave) return;
          const access: Access =
            selection === "editor" || selection === "unlinked"
              ? { kind: selection }
              : {
                  kind: "teacher",
                  teacherId: selection.slice("teacher:".length),
                };
          onSave(access);
        }}
      >
        <div className="min-w-0">
          <h3 className="break-words font-medium text-foreground">
            {account.name}
          </h3>
          <p className="break-words text-sm text-text-muted">{account.email}</p>
        </div>
        {account.isOwner ? (
          <p className="text-sm text-text-muted">CDF 管理者</p>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
            <Select
              aria-label={`${account.name}（${account.email}）的 CDF 存取權限`}
              options={options}
              value={unavailable && selection === current ? "" : selection}
              placeholder={unavailable ? "選擇新的存取權限" : undefined}
              description={
                unavailable
                  ? linked
                    ? `目前連結：${linked.name}（${linked.id}）`
                    : `找不到教師（${account.teacherId}）`
                  : undefined
              }
              onChange={(event) => setSelected(event.target.value)}
              disabled={busy}
            />
            <Button
              type="submit"
              aria-label={`儲存 ${account.name}（${account.email}）的 CDF 存取權限`}
              disabled={!canSave}
            >
              儲存
            </Button>
          </div>
        )}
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
        setAssignments(await response.json() as Assignments);
      } catch {
        if (!controller.signal.aborted) {
          setError("無法載入 CDF 存取權限，請稍後再試。");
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

  async function save(account: Account, access: Access) {
    if (!assignments || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/cdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          operation: "updateAccountAccess",
          revision: assignments.revision,
          userId: account.id,
          access,
        }),
      });
      if (!response.ok) {
        if (response.status === 409) {
          setError("課務紀錄已變更，請查看最新資料後再儲存。");
          reload();
          return;
        }
        if (response.status === 401 || response.status === 403)
          setAssignments(null);
        setError(await responseError(response));
        return;
      }
      const { revision } = await response.json() as {revision:number};
      setAssignments({
        ...assignments,
        revision,
        users: assignments.users.map((entry) =>
          entry.id === account.id
            ? {
                ...entry,
                canEdit: access.kind === "editor",
                teacherId: access.kind === "teacher" ? access.teacherId : null,
              }
            : entry
        ),
      });
      setNotice(`已儲存 ${account.name} 的 CDF 存取權限。`);
    } catch {
      setError("無法儲存 CDF 存取權限，請稍後再試。");
    } finally {
      setBusy(false);
    }
  }

  const usedTeachers = new Set(
    assignments?.users.map(({ teacherId }) => teacherId)
  );
  return (
    <section
      className="rounded-lg border border-border bg-surface-elevated p-6"
      aria-labelledby="cdf-account-access"
    >
      <h2
        id="cdf-account-access"
        className="text-lg font-semibold text-foreground"
      >
        CDF 存取權限
      </h2>
      <p className="mb-2 text-sm text-text-muted">
        選擇教師後，帳戶可查看該教師的課務紀錄及點名。CDF
        編輯者可查看及編輯所有課務紀錄。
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
          正在載入 CDF 存取權限…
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
      {assignments?.users.length === 0 && (
        <p className="text-sm text-text-muted">尚未有 Eden 帳戶。</p>
      )}
      {assignments && assignments.users.length > 0 && (
        <ul className="divide-y divide-border">
          {assignments.users.map((account) => (
            <AccountAccessRow
              key={`${account.id}:${account.canEdit}:${account.teacherId ?? ""}`}
              account={account}
              teachers={assignments.teachers.filter(
                ({ id }) => id === account.teacherId || !usedTeachers.has(id)
              )}
              busy={busy}
              onSave={(access) => void save(account, access)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
