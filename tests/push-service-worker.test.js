import { expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function loadWorker(windows = []) {
  const origin = "https://crew.example.org";
  const listeners = {};
  const openWindow = mock(async () => undefined);
  const showNotification = mock(async () => undefined);
  runInNewContext(
    readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"),
    {
      URL,
      self: {
        addEventListener: (type, listener) => {
          listeners[type] = listener;
        },
        location: { origin },
        registration: { showNotification },
        clients: { matchAll: async () => windows, openWindow },
      },
    }
  );
  async function dispatch(type, properties) {
    let pending;
    listeners[type]({
      ...properties,
      waitUntil: (promise) => {
        pending = promise;
      },
    });
    await pending;
  }
  return { origin, dispatch, openWindow, showNotification };
}

test("standard and Apple events display notifications with their correct same-origin destinations", async () => {
  const { origin, dispatch, showNotification } = loadWorker();
  const todo = `${origin}/todo`;
  const cdf = `${origin}/cdf/attendance?date=2026-12-12`;
  await dispatch("push", {
    data: { json: () => ({ title: "Todo", body: "Reminder", navigate: todo }) },
  });
  await dispatch("push", {
    notification: { title: "CDF", body: "Reminder", navigate: cdf },
  });
  await dispatch("push", {
    data: {
      json: () => ({
        web_push: 8030,
        notification: {
          title: "CDF fallback",
          body: "Reminder",
          navigate: cdf,
        },
      }),
    },
  });
  expect(showNotification.mock.calls).toEqual([
    [
      "Todo",
      { body: "Reminder", icon: "/icons/icon-192.png", data: { target: todo } },
    ],
    [
      "CDF",
      {
        body: "Reminder",
        icon: "/icons/icon-192.png",
        data: { target: cdf },
        navigate: cdf,
      },
    ],
    [
      "CDF fallback",
      { body: "Reminder", icon: "/icons/icon-192.png", data: { target: cdf } },
    ],
  ]);
});

test("notification clicks focus relevant tabs or open an allowed destination", async () => {
  const focus = mock(async () => undefined);
  const close = mock(() => undefined);
  const todo = "https://crew.example.org/todo";
  const { dispatch, openWindow } = loadWorker([{ url: todo, focus }]);
  await dispatch("notificationclick", {
    notification: { close, data: { target: todo } },
  });
  expect(focus).toHaveBeenCalledTimes(1);
  expect(openWindow).not.toHaveBeenCalled();

  await dispatch("notificationclick", {
    notification: {
      close,
      data: { target: "/cdf/attendance?date=2026-12-12&extra=1" },
    },
  });
  expect(openWindow).toHaveBeenCalledWith(
    "https://crew.example.org/cdf/attendance?date=2026-12-12"
  );
  await dispatch("notificationclick", {
    notification: { close, data: { target: "https://another.example/todo" } },
  });
  expect(openWindow).toHaveBeenCalledTimes(1);
  expect(close).toHaveBeenCalledTimes(3);
});
