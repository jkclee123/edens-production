"use client";

import Link from "next/link";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import {
  CalendarCheck,
  CalendarDays,
  Clock3,
  GraduationCap,
  RefreshCw,
  UsersRound,
} from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CdfEditor, type EditTarget } from "./edit/CdfEditor";
import { DetailDialog, type DetailTarget } from "./details";
import { actionClass } from "./controls";
import { today as hongKongToday } from "@/lib/cdf/engine";
import type { Change, Data } from "@/lib/cdf/types";
import {
  displayDate,
  displayMonth,
  displaySaveError,
  monday,
  shiftDate,
} from "./view-data";
import { Loading } from "@/components/Loading";
import { ErrorState } from "@/components/ErrorState";

const sections = {
  attendance: { label: "出席紀錄", icon: CalendarCheck },
  schedule: { label: "時間表", icon: CalendarDays },
  hours: { label: "教學時數", icon: Clock3 },
  students: { label: "學生", icon: UsersRound },
  teachers: { label: "教師", icon: GraduationCap },
};

export type CdfSection = keyof typeof sections;

type Snapshot = { data: Data; revision: number; canEdit: boolean };
type EditorState = { target: EditTarget; snapshot: Snapshot };
type Workspace = {
  data: Data;
  canEdit: boolean;
  today: string;
  month: string;
  week: string;
  onMonth: (month: string) => void;
  onWeek: (week: string) => void;
  onEdit: (target: EditTarget) => void;
  onDetail: (target: DetailTarget) => void;
};

const WorkspaceContext = createContext<Workspace | null>(null);

export function useCdfWorkspace() {
  const context = useContext(WorkspaceContext);
  if (!context) throw new Error("CDF workspace is unavailable");
  return context;
}

export function CdfWorkspace({ children }: { children: ReactNode }) {
  const segment = useSelectedLayoutSegment();
  const section: CdfSection =
    segment && Object.hasOwn(sections, segment)
      ? (segment as CdfSection)
      : "attendance";
  const pathname = usePathname();
  const [today, setToday] = useState("");
  const [periodMonth, setMonth] = useState("");
  const [periodWeek, setWeek] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [activity, setActivity] = useState(false);
  const [message, setMessage] = useState("");
  const [detail, setDetail] = useState<DetailTarget | null>(null);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const current = useRef<Snapshot | null>(null);
  const modal = useRef<"detail" | "edit" | null>(null);
  const read = useRef<AbortController | null>(null);
  const pendingSave = useRef(false);
  const lastPath = useRef(pathname);
  const opener = useRef<HTMLElement | null>(null);

  const applySnapshot = useCallback((value: Snapshot | null) => {
    current.current = value;
    setSnapshot(value);
  }, []);

  const clearAccess = useCallback(() => {
    applySnapshot(null);
    setDetail(null);
    setEditor(null);
    setMessage("");
    modal.current = null;
    opener.current = null;
    setError("未能存取 CDF 課務紀錄，請重新登入或聯絡管理員。");
  }, [applySnapshot]);

  const refresh = useCallback(
    async (force = false) => {
      if (
        modal.current ||
        pendingSave.current ||
        read.current ||
        (!force && document.hidden)
      )
        return;
      const active = new AbortController();
      read.current = active;
      setToday(hongKongToday());
      setActivity(true);
      try {
        const known = current.current;
        const query =
          known && !force
            ? `?revision=${known.revision}&canEdit=${known.canEdit}`
            : "";
        const response = await fetch(`/api/cdf${query}`, {
          cache: "no-store",
          signal: active.signal,
        });
        if (active.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          clearAccess();
          return;
        }
        if (response.status === 204) {
          setError("");
          return;
        }
        if (!response.ok) throw new Error();
        const next: Snapshot = await response.json();
        if (active.signal.aborted || modal.current || pendingSave.current)
          return;
        if (
          !known ||
          next.revision !== known.revision ||
          next.canEdit !== known.canEdit
        )
          applySnapshot(next);
        setError("");
      } catch {
        if (!active.signal.aborted) {
          setError(
            current.current
              ? "暫時無法更新資料，現正顯示上次成功載入的紀錄。"
              : "無法載入 CDF 課務紀錄。"
          );
        }
      } finally {
        if (read.current === active) {
          read.current = null;
          setActivity(false);
        }
      }
    },
    [applySnapshot, clearAccess]
  );

  useEffect(() => {
    const onFocus = () => void refresh();
    void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const interval = window.setInterval(onFocus, 15_000);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      read.current?.abort();
      read.current = null;
    };
  }, [refresh]);

  const closeModal = useCallback(() => {
    modal.current = null;
    setDetail(null);
    setEditor(null);
    const lastOpener = opener.current;
    opener.current = null;
    requestAnimationFrame(() => {
      if (lastOpener?.isConnected) lastOpener.focus({ preventScroll: true });
    });
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (lastPath.current !== pathname) {
      lastPath.current = pathname;
      setMessage("");
      if (modal.current && !pendingSave.current) closeModal();
    }
  }, [pathname, closeModal]);

  function pauseRefresh() {
    read.current?.abort();
    read.current = null;
    setActivity(false);
    if (!modal.current)
      opener.current = document.activeElement as HTMLElement | null;
  }

  function openDetail(target: DetailTarget) {
    pauseRefresh();
    modal.current = "detail";
    setDetail(target);
  }

  function openEditor(target: EditTarget) {
    const value = current.current;
    if (!value?.canEdit) return;
    pauseRefresh();
    modal.current = "edit";
    setDetail(null);
    setEditor({ target, snapshot: value });
    setMessage("");
  }

  async function save(change: Change) {
    if (!editor || pendingSave.current) throw new Error("請稍候再試。");
    pendingSave.current = true;
    try {
      let response: Response;
      try {
        response = await fetch("/api/cdf", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ change, revision: editor.snapshot.revision }),
        });
      } catch {
        throw new Error("暫時無法連線，請稍後重試。");
      }

      if (response.status === 401 || response.status === 403) {
        clearAccess();
        throw new Error("你沒有編輯 CDF 課務紀錄的權限。");
      }
      if (response.status === 409)
        throw new Error("紀錄已由其他操作更新，請關閉表單後重新開啟再編輯。");
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(
          typeof payload?.error === "string"
            ? displaySaveError(editor.snapshot.data, payload.error)
            : "無法儲存紀錄，請稍後重試。"
        );
      }

      setMessage("紀錄已儲存。");
    } finally {
      pendingSave.current = false;
    }
    closeModal();
  }

  const month = periodMonth || today.slice(0, 7);
  const week = periodWeek || (today ? monday(today) : "");
  const weekLast = week ? shiftDate(week, 6) : "";
  const context =
    section === "schedule" && week
      ? `${displayDate(week, true)} 至 ${displayDate(weekLast, week.slice(0, 4) !== weekLast.slice(0, 4))}`
      : (section === "attendance" || section === "hours") && month
        ? displayMonth(month)
        : "";
  const workspace =
    snapshot && today
      ? {
          data: snapshot.data,
          canEdit: snapshot.canEdit,
          today,
          month,
          week,
          onMonth: setMonth,
          onWeek: setWeek,
          onEdit: openEditor,
          onDetail: openDetail,
        }
      : null;

  return (
    <div className="mx-auto min-w-0 max-w-[105rem] space-y-5">
      <nav
        aria-label="CDF 課務紀錄"
        className="overflow-x-auto rounded-xl border border-border bg-surface p-1"
      >
        <ul className="flex min-w-max gap-1">
          {Object.entries(sections).map(([key, { label, icon: Icon }]) => (
            <li key={key}>
              <Link
                href={`/cdf/${key}`}
                aria-current={key === section ? "page" : undefined}
                className={`flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent
                  ${key === section ? "bg-violet-950 text-violet-200" : "text-text-muted hover:bg-surface-elevated hover:text-foreground"}`}
              >
                <Icon size={16} aria-hidden="true" /> {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">
            {sections[section].label}
          </h1>
          {context && <p className="mt-1 text-sm text-text-muted">{context}</p>}
        </div>
        <button
          type="button"
          className={actionClass}
          onClick={() => void refresh(true)}
          disabled={activity}
        >
          <RefreshCw
            size={15}
            aria-hidden="true"
            className={activity ? "motion-safe:animate-spin" : ""}
          />{" "}
          重新載入
        </button>
      </header>
      {snapshot && error && (
        <p
          role="status"
          className="rounded-lg border border-amber-800/60 bg-amber-950/40 px-3 py-2 text-sm text-amber-200"
        >
          {error}
        </p>
      )}
      {message && (
        <p
          role="status"
          className="rounded-lg border border-emerald-800/60 bg-emerald-950/40 px-3 py-2 text-sm text-emerald-200"
        >
          {message}
        </p>
      )}
      {workspace ? (
        <WorkspaceContext.Provider value={workspace}>
          {children}
        </WorkspaceContext.Provider>
      ) : error ? (
        <div role="alert">
          <ErrorState title="無法載入資料" message={error} />
        </div>
      ) : (
        <Loading message="載入課務紀錄..." />
      )}
      {snapshot && detail && (
        <DetailDialog
          data={snapshot.data}
          target={detail}
          onClose={closeModal}
          onEdit={snapshot.canEdit ? openEditor : undefined}
        />
      )}
      {editor && (
        <CdfEditor
          data={editor.snapshot.data}
          target={editor.target}
          onClose={closeModal}
          onSave={save}
        />
      )}
    </div>
  );
}
