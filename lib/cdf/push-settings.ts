type PushRequest =
  | { operation: "pushSettings"; endpoint?: string }
  | {
      operation: "pushSubscribe";
      subscription: {
        endpoint: string;
        keys: { auth: string; p256dh: string };
      };
    }
  | { operation: "pushUnsubscribe" | "pushTest"; endpoint: string };

type PushConfig = { publicKey: string | null; enabled: boolean };
type EnableOperation = { cancelled: boolean; saving?: Promise<unknown> };

const unavailable = "暫時未能處理點名提醒，請稍後再試。";
let enabling: EnableOperation | undefined;
let signingOut = false;

export function getCdfPushManager(): PushManager | null {
  if (typeof window === "undefined") return null;
  const manager = (window as Window & { pushManager?: PushManager })
    .pushManager;
  return typeof manager?.getSubscription === "function" &&
    typeof manager.subscribe === "function"
    ? manager
    : null;
}

async function request<T>(body: PushRequest, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch("/api/cdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }).catch(() => {
    throw new Error(unavailable);
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(
      typeof result?.error === "string" ? result.error : unavailable
    );
  }
  return response.json().catch(() => {
    throw new Error(unavailable);
  });
}

function decodePublicKey(key: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]{87}$/.test(key)) throw new Error(unavailable);
  const bytes = Uint8Array.from(
    atob(key.replace(/-/g, "+").replace(/_/g, "/")),
    (character) => character.charCodeAt(0)
  );
  if (bytes[0] !== 4) throw new Error(unavailable);
  return bytes;
}

export async function loadCdfPushSettings(
  manager: PushManager,
  signal: AbortSignal
) {
  const subscription = await manager.getSubscription();
  signal.throwIfAborted();
  const config = await request<PushConfig>(
    {
      operation: "pushSettings",
      endpoint: subscription?.endpoint,
    },
    signal
  );
  signal.throwIfAborted();
  // The server drops expired endpoints, so discard the browser's stale copy too.
  if (subscription && config.enabled === false)
    await subscription.unsubscribe();
  const activeSubscription = config.enabled ? subscription : null;
  return {
    activeSubscription,
    applicationServerKey:
      !activeSubscription && config.publicKey
        ? decodePublicKey(config.publicKey)
        : null,
  };
}

export async function enableCdfPush(
  manager: PushManager,
  applicationServerKey: Uint8Array<ArrayBuffer>
) {
  if (enabling || signingOut) throw new Error(unavailable);
  const operation: EnableOperation = { cancelled: false };
  enabling = operation;
  let subscription: PushSubscription | undefined;
  try {
    // Keep the permission prompt inside the tap/click that enables reminders.
    subscription = await manager.subscribe({
      applicationServerKey,
      userVisibleOnly: true,
    });
    if (operation.cancelled) throw new Error(unavailable);
    const { keys } = subscription.toJSON();
    if (!keys?.auth || !keys.p256dh) throw new Error(unavailable);
    operation.saving = request({
      operation: "pushSubscribe",
      subscription: {
        endpoint: subscription.endpoint,
        keys: {
          auth: keys.auth.replace(/=+$/, ""),
          p256dh: keys.p256dh.replace(/=+$/, ""),
        },
      },
    });
    await operation.saving;
  } catch (error) {
    await subscription?.unsubscribe().catch(() => {});
    throw error;
  } finally {
    if (enabling === operation) enabling = undefined;
  }
}

export async function disableCdfPush(subscription: PushSubscription) {
  await request({
    operation: "pushUnsubscribe",
    endpoint: subscription.endpoint,
  });
  await subscription.unsubscribe();
}

export async function testCdfPush(subscription: PushSubscription) {
  await request({ operation: "pushTest", endpoint: subscription.endpoint });
}

export async function signOutWithCdfPushCleanup(
  signOut: () => Promise<unknown>
) {
  if (signingOut) return;
  signingOut = true;
  const pending = enabling;
  if (pending) pending.cancelled = true;
  try {
    // Finish an in-flight save, but do not wait for a pending permission prompt.
    await pending?.saving?.catch(() => {});
    const subscription = await getCdfPushManager()
      ?.getSubscription()
      .catch(() => null);
    if (subscription) {
      await Promise.allSettled([
        request({
          operation: "pushUnsubscribe",
          endpoint: subscription.endpoint,
        }),
        subscription.unsubscribe(),
      ]);
    }
  } finally {
    try {
      await signOut();
    } finally {
      signingOut = false;
    }
  }
}
