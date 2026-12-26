"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui";
import {
  disablePush,
  enablePush,
  loadPushSettings,
  supportsPush,
  type PushKind,
} from "@/lib/cdf/push-settings";

type Settings = NonNullable<Awaited<ReturnType<typeof loadPushSettings>>>;
type State =
  | { kind: "loading" | "unsupported" | "error" }
  | { kind: "ready"; settings: Settings };

const deniedNotice =
  "通知權限已被拒絕。請在系統或瀏覽器設定允許通知，然後重新載入。";
const options = [
  { kind: "todo", label: "待辦事項提醒" },
  { kind: "cdf", label: "CDF 點名提醒" },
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
  const [action, setAction] = useState<PushKind | "refreshing" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!supportsPush()) {
      setAction(null);
      setState({ kind: "unsupported" });
      return;
    }
    const controller = new AbortController();
    void loadPushSettings(controller.signal).then(
      (settings) => {
        if (controller.signal.aborted) return;
        setAction(null);
        setState(
          settings ? { kind: "ready", settings } : { kind: "unsupported" }
        );
      },
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        setAction(null);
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
      setAction("refreshing");
      setError(
        !enabled && permissionDenied()
          ? deniedNotice
          : requestError(failure, "無法更改推播設定，請稍後再試。")
      );
    } finally {
      // Keep the switches mounted while confirming the saved preferences.
      setRefresh((value) => value + 1);
    }
  }

  const denied = state.kind === "ready" && permissionDenied();

  return (
    <section
      className="space-y-4 rounded-lg border border-border bg-surface-elevated px-4 py-6 sm:px-6"
      aria-labelledby={titleId}
    >
      <h2 id={titleId} className="text-lg font-semibold text-foreground">
        此裝置的推播提醒
      </h2>
      {state.kind === "unsupported" && (
        <p className="text-sm text-text-muted">
          此瀏覽器或裝置暫未支援推播。如使用 iPhone 或 iPad，請在 Safari
          將網站加入主畫面，再從主畫面開啟。
        </p>
      )}
      {state.kind === "loading" && <p role="status">正在載入推播設定…</p>}
      {state.kind === "ready" && (
        <>
          {options
            .filter(({ kind }) => kind === "todo" || isOwner)
            .map(({ kind, label }) => {
              const enabled = state.settings.preferences[kind];
              const unavailable =
                !enabled && (denied || !state.settings.applicationServerKey);
              return (
                <button
                  key={kind}
                  type="button"
                  role="switch"
                  aria-checked={action === kind ? !enabled : enabled}
                  disabled={Boolean(action) || unavailable}
                  className={`group flex min-h-13 w-full items-center justify-between gap-3 rounded-full bg-[#353537] px-5 py-3 text-left text-base text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-default ${unavailable ? "opacity-60" : ""}`}
                  onClick={() => void toggle(kind)}
                >
                  <span>{label}</span>
                  <span
                    aria-hidden="true"
                    className="h-7 w-15 shrink-0 rounded-full bg-[#646469] p-0.5 transition-colors duration-200 group-aria-checked:bg-[#4cd964] motion-reduce:transition-none"
                  >
                    <span className="block h-6 w-9 origin-left rounded-full bg-white shadow-sm transition-[translate,scale,transform-origin] duration-250 ease-[cubic-bezier(0.2,0.9,0.3,1)] group-aria-checked:origin-right group-aria-checked:translate-x-5 motion-safe:group-[:enabled:active]:scale-x-115 motion-reduce:transition-none" />
                  </span>
                </button>
              );
            })}
          {!denied && !state.settings.applicationServerKey && (
            <p className="text-sm text-text-muted">推播提醒暫未開放。</p>
          )}
        </>
      )}
      {(error || denied) && (
        <p role="alert" className="text-sm text-error">
          {error || deniedNotice}
        </p>
      )}
      {notice && (
        <p role="status" className="sr-only">
          {notice}
        </p>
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
