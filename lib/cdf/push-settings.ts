export type PushKind = "todo" | "cdf";

type Preferences = Record<PushKind, boolean>;
type PushRequest =
  | { operation: "pushSettings"; endpoint?: string }
  | {
      operation: "pushSubscribe";
      kind: PushKind;
      subscription: {
        endpoint: string;
        keys: { auth: string; p256dh: string };
      };
    }
  | { operation: "pushUnsubscribe"; endpoint: string; kind?: PushKind }
  | { operation: "pushTodoTime"; endpoint: string; todoTime: string };

type Device = { manager: PushManager; registration: ServiceWorkerRegistration };
type PushConfig = Preferences & { publicKey: string | null; todoTime?: string };
type Change = { cancelled: boolean; saving?: Promise<unknown> };

const unavailable = "暫時未能處理推播提醒，請稍後再試。";
const defaultTodoTime = "07:00";
let changing: Change | undefined;
let loggingOut: Promise<void> | undefined;

function validTodoTime(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 5 &&
    /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  );
}

function usable(manager?: PushManager): manager is PushManager {
  return (
    typeof manager?.getSubscription === "function" &&
    typeof manager.subscribe === "function"
  );
}

function windowManager() {
  const manager = (window as Window & { pushManager?: PushManager })
    .pushManager;
  return usable(manager) ? manager : null;
}

export function supportsPush() {
  return (
    typeof window !== "undefined" &&
    typeof Notification !== "undefined" &&
    Boolean(navigator.serviceWorker) &&
    (Boolean(windowManager()) || "PushManager" in window)
  );
}

function workerReady(signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<ServiceWorkerRegistration>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    navigator.serviceWorker.ready.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", abort);
    });
  });
}

async function request<T>(body: PushRequest, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch("/api/push", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch(() => {
    throw new Error(unavailable);
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const message =
      result && typeof result === "object" && "error" in result
        ? result.error
        : null;
    throw new Error(typeof message === "string" ? message : unavailable);
  }
  return result as T;
}

function decodePublicKey(key: string): Uint8Array<ArrayBuffer> {
  if (!/^B[A-Za-z0-9_-]{86}$/.test(key)) throw new Error(unavailable);
  return Uint8Array.from(
    atob(key.replace(/-/g, "+").replace(/_/g, "/")),
    (character) => character.charCodeAt(0)
  );
}

async function clearNotifications(registration?: ServiceWorkerRegistration) {
  try {
    const notifications = await registration?.getNotifications();
    notifications?.forEach((notification) => notification.close());
  } catch {
    // Cleanup is best-effort on browsers without notification enumeration.
  }
}

export async function loadPushSettings(signal: AbortSignal) {
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
  const registration = await workerReady(bounded);
  const manager = windowManager() ?? registration.pushManager;
  if (!usable(manager)) return null;

  const subscription = await manager.getSubscription();
  bounded.throwIfAborted();
  const config = await request<PushConfig>(
    { operation: "pushSettings", endpoint: subscription?.endpoint },
    bounded
  );
  bounded.throwIfAborted();

  const preferences = { todo: config.todo, cdf: config.cdf };
  const enabled = preferences.todo || preferences.cdf;
  if (subscription && !enabled) {
    const removed = await subscription.unsubscribe();
    if (!removed && (await manager.getSubscription()))
      throw new Error(unavailable);
    await clearNotifications(registration);
  }
  return {
    device: { registration, manager },
    preferences,
    todoTime: validTodoTime(config.todoTime)
      ? config.todoTime
      : defaultTodoTime,
    subscription: enabled ? subscription : null,
    applicationServerKey: config.publicKey
      ? decodePublicKey(config.publicKey)
      : null,
  };
}

export async function enablePush(
  device: Device,
  kind: PushKind,
  current: PushSubscription | null,
  applicationServerKey: Uint8Array<ArrayBuffer> | null
) {
  if (changing || loggingOut || (!current && !applicationServerKey))
    throw new Error(unavailable);
  const change: Change = { cancelled: false };
  changing = change;
  let subscription = current;
  try {
    // The first subscription must start during the button gesture.
    subscription ??= await device.manager.subscribe({
      applicationServerKey,
      userVisibleOnly: true,
    });
    if (change.cancelled) throw new Error(unavailable);
    const { keys } = subscription.toJSON();
    if (!keys?.auth || !keys.p256dh) throw new Error(unavailable);
    change.saving = request({
      operation: "pushSubscribe",
      kind,
      subscription: {
        endpoint: subscription.endpoint,
        keys: {
          auth: keys.auth.replace(/=+$/, ""),
          p256dh: keys.p256dh.replace(/=+$/, ""),
        },
      },
    });
    await change.saving;
  } catch (error) {
    if (!current) await subscription?.unsubscribe().catch(() => undefined);
    throw error;
  } finally {
    if (changing === change) changing = undefined;
  }
}

export async function disablePush(
  device: Device,
  kind: PushKind,
  subscription: PushSubscription
) {
  if (changing || loggingOut) throw new Error(unavailable);
  const change: Change = { cancelled: false };
  changing = change;
  try {
    const saving = request<Preferences>({
      operation: "pushUnsubscribe",
      endpoint: subscription.endpoint,
      kind,
    });
    change.saving = saving;
    const preferences = await saving;
    if (!preferences.todo && !preferences.cdf) {
      await subscription.unsubscribe();
      await clearNotifications(device.registration);
    }
  } finally {
    if (changing === change) changing = undefined;
  }
}

export async function saveTodoTime(
  subscription: PushSubscription,
  todoTime: string
) {
  if (changing || loggingOut || !validTodoTime(todoTime))
    throw new Error(unavailable);
  const saving = request<{ ok: true }>({
    operation: "pushTodoTime",
    endpoint: subscription.endpoint,
    todoTime,
  });
  const change: Change = { cancelled: false, saving };
  changing = change;
  try {
    if ((await saving).ok !== true) throw new Error(unavailable);
  } finally {
    if (changing === change) changing = undefined;
  }
}

async function cleanupPush() {
  const pending = changing;
  if (pending) pending.cancelled = true;
  // Finish a save already in flight. A permission prompt can stay open indefinitely.
  await pending?.saving?.catch(() => undefined);
  if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
  const registration = await navigator.serviceWorker
    .getRegistration()
    .catch(() => undefined);
  const manager = windowManager() ?? registration?.pushManager;
  const subscription = usable(manager)
    ? await manager.getSubscription().catch(() => null)
    : null;
  if (subscription) {
    await Promise.allSettled([
      request({
        operation: "pushUnsubscribe",
        endpoint: subscription.endpoint,
      }),
      subscription.unsubscribe(),
    ]);
  }
  await clearNotifications(registration);
}

export function disablePushOnLogout(): Promise<void> {
  loggingOut ??= cleanupPush()
    .catch(() => undefined)
    .finally(() => {
      loggingOut = undefined;
    });
  return loggingOut;
}
