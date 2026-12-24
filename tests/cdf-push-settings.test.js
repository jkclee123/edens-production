import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import {
  disableCdfPush,
  enableCdfPush,
  getCdfPushManager,
  loadCdfPushSettings,
  signOutWithCdfPushCleanup,
  testCdfPush,
} from "../lib/cdf/push-settings";

const originalFetch = globalThis.fetch;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const endpoint = "https://web.push.apple.com/test-subscription";
const key = Uint8Array.of(4, ...new Uint8Array(64));
const publicKey = Buffer.from(key).toString("base64url");

let subscription;
let manager;
let requests;

beforeEach(() => {
  subscription = {
    endpoint,
    toJSON: () => ({ keys: { auth: "auth==", p256dh: "key=" } }),
    unsubscribe: mock(async () => true),
  };
  manager = {
    getSubscription: mock(async () => subscription),
    subscribe: mock(async () => subscription),
  };
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { pushManager: manager },
  });
  requests = [];
  globalThis.fetch = mock(async (url, options) => {
    expect(url).toBe("/api/cdf");
    expect(options.method).toBe("POST");
    expect(options.cache).toBe("no-store");
    const payload = JSON.parse(options.body);
    requests.push(payload);
    return Response.json(
      payload.operation === "pushSettings"
        ? { publicKey, enabled: false }
        : { ok: true }
    );
  });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalWindow)
    Object.defineProperty(globalThis, "window", originalWindow);
  else delete globalThis.window;
});

test("settings use only a direct window push manager and prefetch the public key", async () => {
  expect(getCdfPushManager()).toBe(manager);
  const signal = new AbortController().signal;
  const settings = await loadCdfPushSettings(manager, signal);
  expect(requests).toEqual([{ operation: "pushSettings", endpoint }]);
  expect(settings.activeSubscription).toBeNull();
  expect(settings.applicationServerKey).toEqual(key);
  expect(manager.subscribe).not.toHaveBeenCalled();
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  window.PushManager = manager.constructor;
  delete window.pushManager;
  expect(getCdfPushManager()).toBeNull();
});

test("a registered device can still be disabled when push setup is unavailable", async () => {
  globalThis.fetch = mock(async () =>
    Response.json({ publicKey: null, enabled: true })
  );
  const settings = await loadCdfPushSettings(
    manager,
    new AbortController().signal
  );
  expect(settings.activeSubscription).toBe(subscription);
  expect(settings.applicationServerKey).toBeNull();
  expect(subscription.unsubscribe).not.toHaveBeenCalled();
});

test("enable starts subscription immediately and saves only the endpoint and browser keys", async () => {
  const pending = enableCdfPush(manager, key);
  expect(manager.subscribe).toHaveBeenCalledWith({
    applicationServerKey: key,
    userVisibleOnly: true,
  });
  expect(requests).toEqual([]);
  await pending;
  expect(requests).toEqual([
    {
      operation: "pushSubscribe",
      subscription: { endpoint, keys: { auth: "auth", p256dh: "key" } },
    },
  ]);
});

test("enable releases the browser subscription if saving fails", async () => {
  globalThis.fetch = mock(async () =>
    Response.json({ error: "未能儲存" }, { status: 503 })
  );
  await expect(enableCdfPush(manager, key)).rejects.toThrow("未能儲存");
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
});

test("test and disable target the current device subscription", async () => {
  await testCdfPush(subscription);
  await disableCdfPush(subscription);
  expect(requests).toEqual([
    { operation: "pushTest", endpoint },
    { operation: "pushUnsubscribe", endpoint },
  ]);
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
});

test("logout still unsubscribes the browser if server cleanup fails", async () => {
  globalThis.fetch = mock(async (_, options) => {
    expect(JSON.parse(options.body)).toEqual({
      operation: "pushUnsubscribe",
      endpoint,
    });
    return Response.json({ error: "未能儲存" }, { status: 503 });
  });
  const signOut = mock(async () => {
    expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  });
  await signOutWithCdfPushCleanup(signOut);
  expect(signOut).toHaveBeenCalledTimes(1);
});

test("a permission prompt that outlasts logout cannot register a subscription", async () => {
  let finishSubscribe;
  manager.subscribe.mockImplementation(
    () =>
      new Promise((resolve) => {
        finishSubscribe = resolve;
      })
  );
  manager.getSubscription.mockResolvedValue(null);
  const pending = enableCdfPush(manager, key);
  const signOut = mock(async () => {});
  await signOutWithCdfPushCleanup(signOut);
  expect(signOut).toHaveBeenCalledTimes(1);
  finishSubscribe(subscription);
  await expect(pending).rejects.toThrow();
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  expect(requests).toEqual([]);
});
