
import { Link } from "@tanstack/react-router";
import { usePathname, usePendingPage, useSearchParams } from "@/lib/navigation";
import { useSession } from "@/lib/session";
import {
  CalendarCheck,
  CalendarDays,
  Clock3,
  GraduationCap,
  UsersRound,
} from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CdfEditor, type EditTarget } from "./edit/CdfEditor";
import { DetailDialog, type DetailTarget } from "./details";
import { lessons, today as hongKongToday } from "@/lib/cdf/engine";
import type { Change, Data, Lesson } from "@/lib/cdf/types";
import { normalizeEmail } from "@/lib/normalizeEmail";
import {
  attendanceLinkDate,
  displaySaveError,
  displayWeek,
  monday,
} from "./view-data";
import { CrewPageLoading } from "@/components/Loading";
import { ErrorState } from "@/components/ErrorState";
import {
  canRecordAttendance,
  resolveSnapshot,
  resolveViewerDetail,
  type Snapshot,
  type SnapshotResponse,
} from "./workspace-data";
import type { RollCallActions, StudentMark } from "./student-roll-call";
import type { AttendanceSave } from "./attendance-form";

const sections = {
  attendance: { label: "出席表", icon: CalendarCheck },
  schedule: { label: "時間表", icon: CalendarDays },
  hours: { label: "時數", icon: Clock3 },
  teachers: { label: "教師", icon: GraduationCap },
  students: { label: "學生", icon: UsersRound },
};

export type CdfSection = keyof typeof sections;

type ModalState<Target> = { target: Target; snapshot: Snapshot };
type Workspace = {
  data: Data;
  canEdit: boolean;
  today: string;
  month: string;
  week: string;
  linkedAttendanceDate?: string;
  rollCall: RollCallActions;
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

type WorkspaceProps = { children: ReactNode; previewing?: boolean };

export function CdfWorkspace({ children, previewing }: WorkspaceProps) {
  const { data: session, status } = useSession();
  if (status === "loading") return <CrewPageLoading />;
  const email = session?.user?.email;
  if (!email) {
    return (
      <ErrorState
        title="無法載入資料"
        message="未能存取 CDF 課務紀錄，請重新登入或聯絡管理員。"
      />
    );
  }
  return (
    <SignedInWorkspace key={normalizeEmail(email)} previewing={previewing}>
      {children}
    </SignedInWorkspace>
  );
}

function SignedInWorkspace({ children, previewing }: WorkspaceProps) {
  const locationPath = usePathname();
  const pathname = previewing ? "/cdf/attendance" : locationPath;
  const segment = pathname.split("/")[2];
  const section: CdfSection =
    segment && Object.hasOwn(sections, segment)
      ? (segment as CdfSection)
      : "attendance";
  const pending = usePendingPage();
  const switchingTabs =
    !previewing &&
    pending?.from.split("/")[1] === "cdf" && pending.to.split("/")[1] === "cdf";
  const searchParams = useSearchParams();
  const linkedAttendanceDate =
    !previewing && segment === "attendance"
      ? attendanceLinkDate(searchParams.getAll("date"))
      : undefined;
  const [today, setToday] = useState("");
  const [periodMonth, setMonth] = useState("");
  const [periodWeek, setWeek] = useState("");
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [detail, setDetail] = useState<ModalState<DetailTarget> | null>(null);
  const [editor, setEditor] = useState<ModalState<EditTarget> | null>(null);
  const current = useRef<Snapshot | null>(null);
  const modal = useRef<"detail" | "edit" | null>(null);
  const read = useRef<AbortController | null>(null);
  const pendingSave = useRef(false);
  const attendanceWrite = useRef<AbortController | null>(null);
  const lastLocation = useRef({ pathname, linkedAttendanceDate, opened: false });
  const opener = useRef<HTMLElement | null>(null);

  const applySnapshot = useCallback((value: Snapshot | null) => {
    current.current = value;
    setSnapshot(value);
  }, []);

  const clearAccess = useCallback(() => {
    attendanceWrite.current?.abort();
    applySnapshot(null);
    setDetail(null);
    setEditor(null);
    setMessage("");
    modal.current = null;
    opener.current = null;
    setError("未能存取 CDF 課務紀錄，請重新登入或聯絡管理員。");
  }, [applySnapshot]);

  const dismissModal = useCallback(() => {
    modal.current = null;
    setDetail(null);
    setEditor(null);
    const lastOpener = opener.current;
    opener.current = null;
    requestAnimationFrame(() => {
      if (lastOpener?.isConnected) lastOpener.focus({ preventScroll: true });
    });
  }, []);

  const refresh = useCallback(
    async (force = false) => {
      if (force) read.current?.abort();
      else if (read.current || document.hidden) return;
      const active = new AbortController();
      read.current = active;
      setToday(hongKongToday());
      try {
        const known = current.current;
        const query = known
          ? `?revision=${encodeURIComponent(known.revision)}&canEdit=${known.canEdit}${known.canEdit ? "&delta=1" : ""}`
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
        const payload = await response.json() as SnapshotResponse;
        if (active.signal.aborted) return;
        if (
          !known ||
          payload.revision !== known.revision ||
          payload.canEdit !== known.canEdit
        ) {
          const next = resolveSnapshot(known, payload);
          if (
            known &&
            (next.canEdit !== known.canEdit ||
              (!next.canEdit &&
                next.data.teachers[0]?.id !== known.data.teachers[0]?.id))
          ) {
            attendanceWrite.current?.abort();
            if (modal.current) dismissModal();
            setMessage("");
          }
          applySnapshot(next);
        }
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
        }
      }
    },
    [applySnapshot, clearAccess, dismissModal]
  );

  useEffect(() => {
    const onFocus = () => void refresh();
    void refresh();
    window.addEventListener("cdf-change", onFocus);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const interval = window.setInterval(onFocus, 15_000);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("cdf-change", onFocus);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      read.current?.abort();
      read.current = null;
      attendanceWrite.current?.abort();
      attendanceWrite.current = null;
      current.current = null;
      modal.current = null;
      opener.current = null;
    };
  }, [refresh]);

  const closeModal = useCallback(() => {
    dismissModal();
    void refresh();
  }, [dismissModal, refresh]);

  const detailTarget = useMemo(() => {
    if (!snapshot || !detail || snapshot.canEdit !== detail.snapshot.canEdit)
      return null;
    return snapshot.canEdit
      ? detail.target
      : resolveViewerDetail(snapshot, detail.snapshot, detail.target);
  }, [snapshot, detail]);

  useEffect(() => {
    if (detail && !detailTarget) dismissModal();
  }, [detail, detailTarget, dismissModal]);

  const rememberOpener = useCallback(() => {
    if (!modal.current)
      opener.current = document.activeElement as HTMLElement | null;
  }, []);

  const openDetail = useCallback(
    (target: DetailTarget, value: Snapshot) => {
      if (!current.current) return;
      rememberOpener();
      modal.current = "detail";
      setDetail({ target, snapshot: value });
      void refresh();
    },
    [rememberOpener, refresh]
  );

  useEffect(() => {
    const previous = lastLocation.current;
    if (
      previous.pathname !== pathname ||
      previous.linkedAttendanceDate !== linkedAttendanceDate
    ) {
      lastLocation.current = { pathname, linkedAttendanceDate, opened: false };
      setMessage("");
      if (modal.current && !pendingSave.current) closeModal();
    }
    if (
      !linkedAttendanceDate ||
      !snapshot?.canEdit ||
      lastLocation.current.opened ||
      pendingSave.current
    ) {
      return;
    }

    lastLocation.current.opened = true;
    setWeek(monday(linkedAttendanceDate));
    openDetail({ kind: "day", date: linkedAttendanceDate }, snapshot);
  }, [pathname, linkedAttendanceDate, snapshot, closeModal, openDetail]);

  function openEditor(target: EditTarget, value: Snapshot) {
    if (!current.current?.canEdit || pendingSave.current) return;
    rememberOpener();
    modal.current = "edit";
    setDetail(null);
    setEditor({ target, snapshot: value });
    setMessage("");
    void refresh();
  }

  async function save(change: Change) {
    if (!editor || pendingSave.current) throw new Error("請稍候再試。");
    if (!current.current?.canEdit)
      throw new Error("你沒有編輯 CDF 課務紀錄的權限。");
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
        read.current?.abort();
        read.current = null;
        clearAccess();
        throw new Error("你沒有編輯 CDF 課務紀錄的權限。");
      }
      if (response.status === 409)
        throw new Error("紀錄已由其他操作更新，請關閉表單後重新開啟再編輯。");
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as {error?: string} | null;
        throw new Error(
          typeof payload?.error === "string"
            ? displaySaveError(editor.snapshot.data, payload.error)
            : "無法儲存紀錄，請稍後重試。"
        );
      }
    } finally {
      pendingSave.current = false;
    }
    if (!current.current?.canEdit || modal.current !== "edit") return;
    read.current?.abort();
    read.current = null;
    setMessage("紀錄已儲存。");
    closeModal();
  }

  const saveAttendance: AttendanceSave = async (revision, lesson, marks) => {
    const value = current.current;
    if (!value || value.canEdit) throw new Error("你沒有記錄出席的權限。");
    if (value.revision !== revision)
      throw new Error("紀錄已更新，請確認最新紀錄後再儲存。");
    const latest = lessons(value.data, lesson.date, lesson.date).find(
      ({ id }) => id === lesson.id
    );
    if (!latest || !canRecordAttendance(value.data, latest))
      throw new Error("你沒有記錄本堂課出席的權限。");
    await postAttendance(value, {
      operation: "recordAttendance",
      date: lesson.date,
      lessonId: lesson.id,
      attendance: marks,
    });
  };

  async function postAttendance(
    value: Snapshot,
    body:
      | ({ operation: "recordStudentAttendance"; date: string } & StudentMark)
      | {
          operation: "recordAttendance";
          date: string;
          lessonId: string;
          attendance: Lesson["attendance"];
        }
  ) {
    if (attendanceWrite.current) throw new Error("請等待其他出席紀錄儲存。");
    const write = new AbortController();
    attendanceWrite.current = write;
    try {
      let response: Response;
      try {
        response = await fetch("/api/cdf", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...body, revision: value.revision }),
          signal: write.signal,
        });
      } catch {
        throw new Error("暫時無法連線，請稍後重試。");
      }

      if (write.signal.aborted) throw new Error("已停止儲存出席紀錄。");
      if (response.status === 401) {
        read.current?.abort();
        read.current = null;
        clearAccess();
        throw new Error("登入已失效，請重新登入。");
      }
      if (response.status === 403 || response.status === 409) {
        await refresh(true);
        throw new Error(
          response.status === 403
            ? "你沒有記錄本堂課出席的權限。"
            : "紀錄已更新，請確認最新紀錄後再儲存。"
        );
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => null) as {error?: string} | null;
        throw new Error(
          typeof payload?.error === "string"
            ? displaySaveError(value.data, payload.error)
            : "無法儲存出席紀錄，請稍後重試。"
        );
      }
      const result = (await response.json()) as { revision?: number | string };
      await refresh(true);
      if (body.operation === "recordAttendance") return value.revision;
      if (!result.revision || current.current?.revision !== result.revision) {
        throw new Error("已儲存，但紀錄有更新或未能重新載入，請核對出席紀錄。");
      }
      return result.revision;
    } finally {
      if (attendanceWrite.current === write) attendanceWrite.current = null;
    }
  }

  async function saveStudentAttendance(
    revision: Snapshot["revision"],
    date: string,
    mark: StudentMark
  ) {
    const value = current.current;
    if (!value || value.revision !== revision)
      throw new Error("紀錄已更新，請核對後再點名。");
    return postAttendance(value, {
      operation: "recordStudentAttendance",
      date,
      ...mark,
    });
  }

  const detailSnapshot =
    snapshot?.canEdit && detailTarget?.kind !== "day" ? detail?.snapshot : snapshot;
  const month = periodMonth || today.slice(0, 7);
  const week = periodWeek || (today ? monday(today) : "");
  const unassigned =
    snapshot?.canEdit === false && !snapshot.data.teachers.length;
  const context =
    (section === "attendance" || section === "schedule") && week
      ? displayWeek(week)
      : "";
  const workspace =
    snapshot && today
      ? {
          data: snapshot.data,
          canEdit: snapshot.canEdit,
          today,
          month,
          week,
          rollCall: { revision: snapshot.revision, save: saveStudentAttendance },
          linkedAttendanceDate: snapshot.canEdit
            ? linkedAttendanceDate
            : undefined,
          onMonth: setMonth,
          onWeek: setWeek,
          onEdit: (target: EditTarget) => openEditor(target, snapshot),
          onDetail: (target: DetailTarget) => openDetail(target, snapshot),
        }
      : null;

  // On entry, keep the spinner in the same spot as the route fallback.
  // Once inside CDF, leave the tabs in place during navigation.
  if (!workspace && !error && !switchingTabs) return <CrewPageLoading />;

  return (
    <div className="@container min-w-0 space-y-5">
      <CdfNavigation section={section} />
      {(section !== "schedule" || !workspace || unassigned) && (
        <header>
          <h2 className="font-display text-2xl font-bold tracking-tight md:text-3xl">
            {sections[section].label}
          </h2>
          {context && !unassigned && (
            <p className="mt-1 text-sm text-text-muted">{context}</p>
          )}
        </header>
      )}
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
      {switchingTabs ? (
        <CrewPageLoading />
      ) : unassigned ? (
        <p
          role="status"
          className="rounded-xl border border-border bg-surface px-4 py-5 text-sm text-text-muted"
        >
          此帳戶尚未分配教師。請聯絡管理員完成分配。
        </p>
      ) : workspace ? (
        <WorkspaceContext.Provider
          key={workspace.canEdit ? "editor" : workspace.data.teachers[0]?.id}
          value={workspace}
        >
          {children}
        </WorkspaceContext.Provider>
      ) : (
        <div role="alert">
          <ErrorState title="無法載入資料" message={error} />
        </div>
      )}
      {snapshot && detailSnapshot && detailTarget && (
        <DetailDialog
          key={detailTarget.kind === "day" ? detailTarget.date : undefined}
          data={detailSnapshot.data}
          target={detailTarget}
          onClose={closeModal}
          onEdit={
            snapshot.canEdit
              ? (target) => openEditor(target, detailSnapshot)
              : undefined
          }
          rollCall={
            detailTarget.kind === "day" && !unassigned
              ? workspace?.rollCall
              : undefined
          }
          attendance={
            !snapshot.canEdit && snapshot.data.teachers[0]
              ? {
                  revision: snapshot.revision,
                  onSave: saveAttendance,
                  onLesson: (lesson) =>
                    openDetail({ kind: "lesson", lesson }, snapshot),
                }
              : undefined
          }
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

function CdfNavigation({ section }: { section: CdfSection }) {
  const keys = Object.keys(sections) as CdfSection[];
  return (
    <nav
      aria-label="CDF 課務紀錄"
      className="rounded-xl border border-border bg-surface p-1"
    >
      <ul className="flex gap-0.5 @min-[32rem]:gap-1">
        {keys.map((key) => {
          const { label, icon: Icon } = sections[key];
          const active = key === section;
          return (
            <li key={key} className="flex-auto @min-[32rem]:flex-none">
              <Link
                to={`/cdf/${key}`}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg text-[0.8125rem] font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent @min-[21rem]:flex-row @min-[21rem]:gap-1 @min-[32rem]:min-h-10 @min-[32rem]:gap-2 @min-[32rem]:px-3 @min-[32rem]:text-sm ${
                  active
                    ? "bg-violet-950 text-violet-200"
                    : "text-text-muted hover:bg-surface-elevated hover:text-foreground"
                }`}
              >
                <Icon size={16} aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
