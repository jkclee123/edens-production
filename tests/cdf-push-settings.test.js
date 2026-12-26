import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import {
  disablePush,
  disablePushOnLogout,
  enablePush,
  loadPushSettings,
  saveTodoTime,
  supportsPush,
} from "../lib/cdf/push-settings";

const endpoint = "https://web.push.apple.com/test-subscription";
const key = Uint8Array.of(4, ...new Uint8Array(64));
const publicKey = Buffer.from(key).toString("base64url");
const originalFetch = globalThis.fetch;
const properties = ["window", "navigator", "Notification"];
const originals = Object.fromEntries(
  properties.map((name) => [
    name,
    Object.getOwnPropertyDescriptor(globalThis, name),
  ])
);
let subscription;
let registration;
let manager;
let notification;
let state;
let requests;

function define(name, value) {
  Object.defineProperty(globalThis, name, { configurable: true, value });
}

function load() {
  return loadPushSettings(new AbortController().signal);
}

beforeEach(() => {
  state = { todo: false, cdf: false, publicKey, todoTime: "07:00" };
  requests = [];
  subscription = {
    endpoint,
    toJSON: () => ({ keys: { auth: "auth==", p256dh: "key=" } }),
    unsubscribe: mock(async () => {
      manager.getSubscription.mockResolvedValue(null);
      return true;
    }),
  };
  manager = {
    getSubscription: mock(async () => null),
    subscribe: mock(async () => {
      manager.getSubscription.mockResolvedValue(subscription);
      return subscription;
    }),
  };
  notification = { close: mock(() => undefined) };
  registration = {
    pushManager: manager,
    getNotifications: mock(async () => [notification]),
  };
  define("window", { PushManager: class {} });
  define("Notification", { permission: "granted" });
  define("navigator", {
    serviceWorker: {
      ready: Promise.resolve(registration),
      getRegistration: mock(async () => registration),
    },
  });
  globalThis.fetch = mock(async (url, options) => {
    expect(url).toBe("/api/push");
    expect(options.method).toBe("POST");
    expect(options.cache).toBe("no-store");
    const body = JSON.parse(options.body);
    requests.push(body);
    if (body.operation === "pushTodoTime") {
      state.todoTime = body.todoTime;
      return Response.json({ ok: true });
    }
    if (body.operation === "pushSubscribe") state[body.kind] = true;
    if (body.operation === "pushUnsubscribe") {
      if (body.kind) state[body.kind] = false;
      else state.todo = state.cdf = false;
    }
    return Response.json(state);
  });
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const name of properties) {
    if (originals[name])
      Object.defineProperty(globalThis, name, originals[name]);
    else delete globalThis[name];
  }
});

test("loads standard service worker settings and prefers the Apple window manager when present", async () => {
  expect(supportsPush()).toBe(true);
  expect((await load()).device.manager).toBe(manager);
  define("window", { pushManager: manager });
  registration.pushManager = { getSubscription: mock(async () => null) };
  expect(supportsPush()).toBe(true);
  expect((await load()).device.manager).toBe(manager);
  expect(registration.pushManager.getSubscription).not.toHaveBeenCalled();
});

test("enables a second reminder on the same subscription and unsubscribes after the last reminder", async () => {
  const initial = await load();
  expect(initial.applicationServerKey).toEqual(key);
  const enabling = enablePush(
    initial.device,
    "todo",
    null,
    initial.applicationServerKey
  );
  expect(manager.subscribe).toHaveBeenCalledTimes(1);
  await enabling;
  expect(requests.at(-1)).toEqual({
    operation: "pushSubscribe",
    kind: "todo",
    subscription: { endpoint, keys: { auth: "auth", p256dh: "key" } },
  });

  const todo = await load();
  await enablePush(
    todo.device,
    "cdf",
    todo.subscription,
    todo.applicationServerKey
  );
  expect(manager.subscribe).toHaveBeenCalledTimes(1);
  expect((await load()).preferences).toEqual({ todo: true, cdf: true });
  await disablePush(todo.device, "todo", subscription);
  expect(subscription.unsubscribe).not.toHaveBeenCalled();
  expect((await load()).preferences).toEqual({ todo: false, cdf: true });
  await disablePush(todo.device, "cdf", subscription);
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  expect(notification.close).toHaveBeenCalledTimes(1);
});

test("loads the device reminder time and saves any minute on the existing endpoint", async () => {
  expect((await load()).todoTime).toBe("07:00");
  state.todo = true;
  state.todoTime = "12:34";
  manager.getSubscription.mockResolvedValue(subscription);
  const settings = await load();
  expect(settings.todoTime).toBe("12:34");

  await saveTodoTime(settings.subscription, "23:59");
  expect(requests.at(-1)).toEqual({
    operation: "pushTodoTime",
    endpoint,
    todoTime: "23:59",
  });
  expect((await load()).todoTime).toBe("23:59");
  await saveTodoTime(settings.subscription, "00:00");
  expect((await load()).todoTime).toBe("00:00");
  expect(manager.subscribe).not.toHaveBeenCalled();
  expect(subscription.unsubscribe).not.toHaveBeenCalled();
});

test("defaults older settings and rejects invalid times without a request", async () => {
  delete state.todoTime;
  expect((await load()).todoTime).toBe("07:00");
  for (const time of ["", "7:00", "24:00", "07:60", "07:00\n"]) {
    await expect(saveTodoTime(subscription, time)).rejects.toThrow();
  }
  expect(requests).toEqual([{ operation: "pushSettings" }]);
});

test("reports a failed save and allows a later edit", async () => {
  globalThis.fetch.mockResolvedValueOnce(
    Response.json({ error: "無法儲存" }, { status: 503 })
  );
  await expect(saveTodoTime(subscription, "09:15")).rejects.toThrow("無法儲存");
  expect((await load()).todoTime).toBe("07:00");
  await saveTodoTime(subscription, "08:45");
  expect((await load()).todoTime).toBe("08:45");
});

test("logout waits for a pending time update before removing the subscription", async () => {
  manager.getSubscription.mockResolvedValue(subscription);
  const saved = Promise.withResolvers();
  globalThis.fetch.mockReturnValueOnce(saved.promise);
  const updating = saveTodoTime(subscription, "09:15");
  const logout = disablePushOnLogout();
  expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  saved.resolve(Response.json({ ok: true }));
  await Promise.all([updating, logout]);
  expect(requests).toEqual([{ operation: "pushUnsubscribe", endpoint }]);
});

test("discards subscriptions missing from the current account, even without VAPID setup", async () => {
  state.publicKey = null;
  manager.getSubscription.mockResolvedValue(subscription);
  const settings = await load();
  expect(settings.subscription).toBeNull();
  expect(settings.applicationServerKey).toBeNull();
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  expect(notification.close).toHaveBeenCalledTimes(1);
});

test("preserves an active reminder when enabling the other fails", async () => {
  state.todo = true;
  manager.getSubscription.mockResolvedValue(subscription);
  const settings = await load();
  globalThis.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(
    enablePush(
      settings.device,
      "cdf",
      subscription,
      settings.applicationServerKey
    )
  ).rejects.toThrow();
  expect(subscription.unsubscribe).not.toHaveBeenCalled();
});

test("logout clears the server, browser and notification center", async () => {
  manager.getSubscription.mockResolvedValue(subscription);
  await disablePushOnLogout();
  expect(requests).toEqual([{ operation: "pushUnsubscribe", endpoint }]);
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  expect(notification.close).toHaveBeenCalledTimes(1);
});

test("logout cleans up notifications even when server removal fails", async () => {
  manager.getSubscription.mockResolvedValue(subscription);
  globalThis.fetch.mockRejectedValueOnce(new Error("offline"));
  await disablePushOnLogout();
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  expect(notification.close).toHaveBeenCalledTimes(1);
});

test("logout does not wait on a pending permission prompt or save its eventual subscription", async () => {
  const settings = await load();
  const permission = Promise.withResolvers();
  manager.subscribe.mockReturnValueOnce(permission.promise);
  const enabling = enablePush(
    settings.device,
    "todo",
    null,
    settings.applicationServerKey
  );
  await disablePushOnLogout();
  permission.resolve(subscription);
  await expect(enabling).rejects.toThrow();
  expect(requests).toEqual([{ operation: "pushSettings" }]);
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
});

test("logout waits for an in-flight subscription save before removing it", async () => {
  const settings = await load();
  const saved = Promise.withResolvers();
  globalThis.fetch.mockReturnValueOnce(saved.promise);
  const enabling = enablePush(
    settings.device,
    "todo",
    null,
    settings.applicationServerKey
  );
  await Promise.resolve();
  expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  const logout = disablePushOnLogout();
  expect(requests).toEqual([{ operation: "pushSettings" }]);
  saved.resolve(Response.json({ ok: true }));
  await Promise.all([enabling, logout]);
  expect(requests.at(-1)).toEqual({ operation: "pushUnsubscribe", endpoint });
});
