"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui";
import {
  disablePush,
  enablePush,
  loadPushSettings,
  supportsPush,
  testPush,
  type PushKind,
} from "@/lib/cdf/push-settings";

type Settings = NonNullable<Awaited<ReturnType<typeof loadPushSettings>>>;
type State =
  | { kind: "loading" | "unsupported" | "error" }
  | { kind: "ready"; settings: Settings };

const deniedNotice =
  "通知權限已被拒絕。請在系統或瀏覽器設定允許通知，然後重新載入。";
const options = [
  {
    kind: "todo",
    label: "待辦事項提醒",
    description: "每天香港時間 07:00 提醒你跟進當天的待辦事項。",
  },
  {
    kind: "cdf",
    label: "CDF 點名提醒",
    description:
      "如當日尚有課堂未完成點名，星期一至五 19:30、星期六及日 15:30 發送提醒。",
  },
] as const;

function permissionDenied() {
  return (
    typeof Notification !== "undefined" && Notification.permission === "denied"
  );
}

function requestError(error: unknown, fallback: string) {
  return error instanceof Error && !(error instanceof DOMException)
    ? error.message
    : fallback;
}

export function PushSettings({ isOwner }: { isOwner: boolean }) {
  const titleId = useId();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [refresh, setRefresh] = useState(0);
  const [action, setAction] = useState<PushKind | "test" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!supportsPush()) {
      setState({ kind: "unsupported" });
      return;
    }
    const controller = new AbortController();
    void loadPushSettings(controller.signal).then(
      (settings) => {
        if (controller.signal.aborted) return;
        setState(
          settings ? { kind: "ready", settings } : { kind: "unsupported" }
        );
      },
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        setState({ kind: "error" });
        setError(requestError(failure, "無法載入推播設定，請稍後再試。"));
      }
    );
    return () => controller.abort();
  }, [refresh]);

  function reload() {
    setState({ kind: "loading" });
    setRefresh((value) => value + 1);
  }

  async function toggle(kind: PushKind) {
    if (state.kind !== "ready" || action) return;
    const { device, preferences, subscription, applicationServerKey } =
      state.settings;
    const enabled = preferences[kind];
    setAction(kind);
    setError("");
    setNotice("");
    try {
      if (enabled && subscription) {
        await disablePush(device, kind, subscription);
      } else {
        await enablePush(device, kind, subscription, applicationServerKey);
      }
      setNotice(enabled ? "已關閉此裝置的提醒。" : "已開啟此裝置的提醒。");
    } catch (failure) {
      setError(
        !enabled && permissionDenied()
          ? deniedNotice
          : requestError(failure, "無法更改推播設定，請稍後再試。")
      );
    } finally {
      reload();
      setAction(null);
    }
  }

  async function sendTest() {
    if (state.kind !== "ready" || !state.settings.subscription || action)
      return;
    setAction("test");
    setError("");
    setNotice("");
    try {
      await testPush(state.settings.subscription);
      setNotice("已發送測試通知，請查看此裝置的通知中心。");
    } catch (failure) {
      setError(requestError(failure, "無法發送測試通知，請稍後再試。"));
      reload();
    } finally {
      setAction(null);
    }
  }

  const denied = state.kind === "ready" && permissionDenied();

  return (
    <section
      className="space-y-3 rounded-lg border border-border bg-surface-elevated p-6"
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className="text-lg font-semibold text-foreground">
        此裝置的推播提醒
      </h2>
      <p className="text-sm text-text-muted">登出後需重新開啟提醒。</p>
      {state.kind === "unsupported" && (
        <p className="text-sm text-text-muted">
          此瀏覽器或裝置暫未支援推播。如使用 iPhone 或 iPad，請在 Safari
          將網站加入主畫面，再從主畫面開啟。
        </p>
      )}
      {state.kind === "loading" && <p role="status">正在載入推播設定…</p>}
      {(error || denied) && (
        <p role="alert" className="text-sm text-error">
          {error || deniedNotice}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-foreground">
          {notice}
        </p>
      )}
      {state.kind === "ready" && (
        <>
          {options
            .filter(({ kind }) => kind === "todo" || isOwner)
            .map(({ kind, label, description }) => {
              const enabled = state.settings.preferences[kind];
              return (
                <div
                  key={kind}
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-medium">{label}</p>
                    <p className="text-sm text-text-muted">{description}</p>
                  </div>
                  <Button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={label}
                    disabled={
                      Boolean(action) ||
                      (!enabled &&
                        (denied || !state.settings.applicationServerKey))
                    }
                    isLoading={action === kind}
                    onClick={() => void toggle(kind)}
                  >
                    {enabled ? "關閉" : "開啟"}
                  </Button>
                </div>
              );
            })}
          {!denied && !state.settings.applicationServerKey && (
            <p className="text-sm text-text-muted">推播提醒暫未開放。</p>
          )}
          {state.settings.subscription && (
            <Button
              type="button"
              variant="secondary"
              disabled={
                Boolean(action) ||
                denied ||
                !state.settings.applicationServerKey
              }
              isLoading={action === "test"}
              onClick={() => void sendTest()}
            >
              發送測試通知
            </Button>
          )}
        </>
      )}
      {(state.kind === "error" || denied) && (
        <Button
          type="button"
          variant="secondary"
          disabled={Boolean(action)}
          onClick={() => {
            setError("");
            setNotice("");
            reload();
          }}
        >
          重新載入
        </Button>
      )}
    </section>
  );
}
