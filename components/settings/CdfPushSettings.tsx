"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui";
import {
  disableCdfPush,
  enableCdfPush,
  getCdfPushManager,
  loadCdfPushSettings,
  testCdfPush,
} from "@/lib/cdf/push-settings";

type Settings = Awaited<ReturnType<typeof loadCdfPushSettings>>;
type State =
  | { kind: "loading" | "unsupported" | "error" }
  | { kind: "ready"; manager: PushManager; settings: Settings };

const deniedNotice =
  "通知權限已被拒絕。請在系統或瀏覽器設定允許通知，然後重新載入。";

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

export function CdfPushSettings() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [refresh, setRefresh] = useState(0);
  const [action, setAction] = useState<"toggle" | "test" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const manager = getCdfPushManager();
    if (!manager) {
      setState({ kind: "unsupported" });
      return;
    }
    const controller = new AbortController();
    void loadCdfPushSettings(manager, controller.signal).then(
      (settings) => {
        if (!controller.signal.aborted)
          setState({ kind: "ready", manager, settings });
      },
      (failure: unknown) => {
        if (controller.signal.aborted) return;
        setState({ kind: "error" });
        setError(requestError(failure, "無法載入點名提醒設定，請稍後再試。"));
      }
    );
    return () => controller.abort();
  }, [refresh]);

  function reload() {
    setState({ kind: "loading" });
    setRefresh((value) => value + 1);
  }

  async function toggle() {
    if (state.kind !== "ready" || action) return;
    const { activeSubscription, applicationServerKey } = state.settings;
    if (!activeSubscription && (!applicationServerKey || permissionDenied()))
      return;
    setAction("toggle");
    setError("");
    setNotice("");
    try {
      if (activeSubscription) {
        await disableCdfPush(activeSubscription);
      } else if (applicationServerKey) {
        await enableCdfPush(state.manager, applicationServerKey);
      }
      setNotice(
        activeSubscription
          ? "已關閉此裝置的點名提醒。"
          : "已開啟此裝置的點名提醒。"
      );
    } catch (failure) {
      if (permissionDenied() && !activeSubscription) {
        setError(deniedNotice);
      } else {
        setError(requestError(failure, "無法更改點名提醒設定，請稍後再試。"));
      }
    } finally {
      reload();
      setAction(null);
    }
  }

  async function sendTest() {
    if (
      state.kind !== "ready" ||
      !state.settings.activeSubscription ||
      action ||
      permissionDenied()
    )
      return;
    setAction("test");
    setError("");
    setNotice("");
    try {
      await testCdfPush(state.settings.activeSubscription);
      setNotice("已發送測試通知，請查看此裝置的通知中心。");
    } catch (failure) {
      setError(requestError(failure, "無法發送測試通知，請稍後再試。"));
      reload();
    } finally {
      setAction(null);
    }
  }

  const denied = state.kind === "ready" && permissionDenied();
  const enabled =
    state.kind === "ready" && Boolean(state.settings.activeSubscription);

  return (
    <section
      className="space-y-3 rounded-lg border border-border bg-surface-elevated p-6"
      aria-labelledby="cdf-push-settings"
    >
      <h2
        id="cdf-push-settings"
        className="text-lg font-semibold text-foreground"
      >
        CDF 點名提醒
      </h2>
      <p className="text-sm text-text-muted">
        如當日仍有課堂未完成點名，此裝置會在香港時間星期一至五 19:30、星期六及日
        15:30 收到提醒。登出後需重新開啟。
      </p>
      {state.kind === "unsupported" && (
        <p className="text-sm text-text-muted">
          此瀏覽器或裝置暫未支援點名提醒。如使用 iPhone 或 iPad，請更新至 iOS 或
          iPadOS 18.4 或以上，在 Safari 將網站加入主畫面，再從主畫面開啟。
        </p>
      )}
      {state.kind === "loading" && (
        <p role="status" className="text-sm text-text-muted">
          正在載入點名提醒設定…
        </p>
      )}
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
      {state.kind === "ready" &&
        !enabled &&
        !denied &&
        !state.settings.applicationServerKey && (
          <p className="text-sm text-text-muted">點名提醒暫未開放。</p>
        )}
      <div className="flex flex-wrap gap-2">
        {state.kind === "ready" && (
          <Button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="此裝置的點名提醒"
            disabled={
              Boolean(action) ||
              (!enabled && (denied || !state.settings.applicationServerKey))
            }
            isLoading={action === "toggle"}
            onClick={() => void toggle()}
          >
            {enabled ? "關閉此裝置的提醒" : "開啟此裝置的提醒"}
          </Button>
        )}
        {enabled && (
          <Button
            type="button"
            variant="secondary"
            disabled={Boolean(action) || denied}
            isLoading={action === "test"}
            onClick={() => void sendTest()}
          >
            發送測試通知
          </Button>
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
      </div>
    </section>
  );
}
