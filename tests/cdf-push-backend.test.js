import { afterEach, expect, mock, setSystemTime, test } from "bun:test";
import { createECDH, randomBytes } from "node:crypto";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

const { generateRequestDetails, generateVAPIDKeys } = await import("web-push");
const requests = [];
const deliveries = [];
mock.module("web-push", () => ({
  generateRequestDetails(subscription, payload, options) {
    requests.push({
      endpoint: subscription.endpoint,
      payload: JSON.parse(payload),
    });
    return generateRequestDetails(subscription, payload, options);
  },
}));

const owner = "jkclee123@gmail.com";
const editor = "another-editor@example.org";
const firstEndpoint = "https://web.push.apple.com/push/first";
const secondEndpoint = "https://web.push.apple.com/push/second";
const origin = "https://edens.example.org";
const date = "2026-12-10";
const vapid = generateVAPIDKeys();
const serverKey = "test-only";
const testEnv = {
  CDF_SERVER_KEY: serverKey,
  CDF_APP_ORIGIN: origin,
  WEB_PUSH_PUBLIC_KEY: vapid.publicKey,
  WEB_PUSH_PRIVATE_KEY: vapid.privateKey,
  WEB_PUSH_SUBJECT: "mailto:cdf@example.org",
};
const originalEnv = Object.fromEntries(
  Object.keys(testEnv).map((name) => [name, process.env[name]])
);
const originalFetch = globalThis.fetch;

afterEach(() => {
  Object.entries(originalEnv).forEach(([name, value]) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  });
  globalThis.fetch = originalFetch;
  requests.length = 0;
  deliveries.length = 0;
  setSystemTime();
});

async function setup(status = () => 201) {
  Object.assign(process.env, testEnv);
  setSystemTime(new Date("2026-12-09T17:00:00.000Z"));
  globalThis.fetch = async (endpoint, options) => {
    deliveries.push({ endpoint, options });
    return new Response(null, { status: status(endpoint) });
  };
  const t = convexTest({
    schema,
    modules: {
      "./_generated/api.js": () => import("../convex/_generated/api"),
      "./cdfPush.ts": () => import("../convex/cdfPush"),
      "./cdfPushDelivery.ts": () => import("../convex/cdfPushDelivery"),
      "./http.ts": () => import("../convex/http"),
    },
  });
  const ownerId = await t.run(async ({ db }) => {
    await db.insert("crewEmails", {
      email: editor,
      normalizedEmail: editor,
      cdfEditor: true,
      createdAt: 1,
    });
    return db.insert("crewEmails", {
      email: owner,
      normalizedEmail: owner,
      createdAt: 1,
    });
  });
  const request = (operation, body, email = owner, key = serverKey) =>
    t.fetch("/cdf", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: JSON.stringify({ email, operation, ...body }),
    });
  return { t, ownerId, request };
}

function subscription(endpoint = firstEndpoint) {
  return {
    endpoint,
    keys: {
      auth: randomBytes(16).toString("base64url"),
      p256dh: createECDH("prime256v1").generateKeys("base64url"),
    },
  };
}

function seedLessons(db, date, lessons) {
  return Promise.all(
    lessons.map(({ attendance, ...overrides }, position) => {
      const classId = `C${position}`;
      return db.insert("cdfLessons", {
        position,
        value: {
          id: `${date}:${classId}`,
          class_id: classId,
          date,
          subject: "Private subject",
          start: "10:00",
          end: "11:00",
          scheduled_teacher: "T001",
          cancelled: false,
          attendance,
          ...overrides,
        },
      });
    })
  );
}

test("the push operations require the server credential and current owner crew membership", async () => {
  const { t, ownerId, request } = await setup();
  await t.run(({ db }) =>
    seedLessons(db, date, [{ attendance: { S001: null } }])
  );
  const device = { endpoint: firstEndpoint };
  const record = { subscription: subscription() };
  const operations = [
    ["pushSettings", device],
    ["pushSubscribe", record],
    ["pushUnsubscribe", device],
    ["pushTest", device],
  ];
  expect((await request("pushSettings", {}, owner, "wrong")).status).toBe(403);
  for (const [operation, body] of operations) {
    expect((await request(operation, body, editor)).status).toBe(403);
  }
  expect(await (await request("pushSubscribe", record)).json()).toEqual({
    ok: true,
  });
  const settings = await request("pushSettings", device);
  expect(settings.headers.get("Cache-Control")).toBe("no-store");
  expect(await settings.json()).toEqual({
    publicKey: vapid.publicKey,
    enabled: true,
  });
  expect(await (await request("pushSettings")).json()).toEqual({
    publicKey: vapid.publicKey,
    enabled: false,
  });
  await t.run(({ db }) => db.delete("crewEmails", ownerId));
  for (const [operation, body] of operations) {
    expect((await request(operation, body)).status).toBe(403);
  }
  await t.action(internal.cdfPushDelivery.sendReminders, {});
  expect(deliveries).toHaveLength(0);
});

test("validates subscriptions, tests actual delivery, and deletes expired endpoints", async () => {
  let result = 201;
  const { request } = await setup(() => result);
  const device = { endpoint: firstEndpoint };
  for (const endpoint of [
    "http://web.push.apple.com/push",
    "https://web.push.apple.com.evil.example/push",
    "https://web.push.apple.com@evil.example/push",
    "https://web.push.apple.com:8443/push",
    "https://web.push.apple.com/push#fragment",
  ]) {
    expect(
      (await request("pushSubscribe", { subscription: subscription(endpoint) }))
        .status
    ).toBe(400);
  }
  const record = subscription();
  expect(
    (await request("pushSubscribe", { subscription: { ...record, keys: {} } }))
      .status
  ).toBe(400);
  expect((await request("pushTest", device)).status).toBe(502);
  expect(deliveries).toHaveLength(0);
  expect(
    (await request("pushSubscribe", { subscription: record })).status
  ).toBe(200);
  expect(await (await request("pushTest", device)).json()).toEqual({
    ok: true,
  });
  expect(deliveries[0]).toMatchObject({
    endpoint: firstEndpoint,
    options: { method: "POST", redirect: "error", headers: { TTL: 300 } },
  });
  expect(requests[0].payload).toEqual({
    web_push: 8030,
    notification: {
      title: "CDF 點名提醒測試",
      body: "已收到課務紀錄推播測試。",
      navigate: `${origin}/cdf/attendance?date=${date}`,
    },
  });

  for (const status of [404, 410]) {
    expect(
      (await request("pushSubscribe", { subscription: record })).status
    ).toBe(200);
    result = status;
    expect((await request("pushTest", device)).status).toBe(502);
    expect((await (await request("pushSettings", device)).json()).enabled).toBe(
      false
    );
  }

  expect(
    (await request("pushSubscribe", { subscription: record })).status
  ).toBe(200);
  delete process.env.WEB_PUSH_PRIVATE_KEY;
  expect(await (await request("pushSettings", device)).json()).toEqual({
    publicKey: null,
    enabled: true,
  });
  expect(await (await request("pushUnsubscribe", device)).json()).toEqual({
    ok: true,
  });
  expect((await (await request("pushSettings", device)).json()).enabled).toBe(
    false
  );
});

test("sends one generic reminder per device and Hong Kong date for outstanding lessons", async () => {
  const { t, request } = await setup();
  await t.run(async ({ db }) => {
    await db.insert("cdfTimetable", {
      position: 0,
      value: {
        class_id: "planned",
        day: "Thu",
        from: date,
        until: date,
        subject: "Private planned subject",
        start: "14:00",
        end: "15:00",
        teacher: "T001",
        students: ["S001"],
      },
    });
    await seedLessons(db, date, [
      { attendance: { S001: "出席", S002: null } },
      { attendance: { S001: null }, cancelled: true },
      { attendance: { S001: "缺席" } },
      { attendance: {} },
      { attendance: { S001: "天氣", S002: null } },
      { attendance: { S001: "老師請假", S002: null } },
    ]);
    await seedLessons(db, "2026-12-11", [{ attendance: { S001: null } }]);
  });

  for (const endpoint of [firstEndpoint, secondEndpoint]) {
    expect(
      (await request("pushSubscribe", { subscription: subscription(endpoint) }))
        .status
    ).toBe(200);
  }
  const run = () => t.action(internal.cdfPushDelivery.sendReminders, {});
  await Promise.all([run(), run()]);
  expect(requests.map(({ endpoint }) => endpoint).sort()).toEqual([
    firstEndpoint,
    secondEndpoint,
  ]);
  for (const { payload } of requests) {
    expect(payload).toEqual({
      web_push: 8030,
      notification: {
        title: "CDF 點名提醒",
        body: "今日有 2 堂課尚未完成點名。",
        navigate: `${origin}/cdf/attendance?date=${date}`,
      },
    });
  }
  expect(deliveries[0].options.headers.TTL).toBe(10800);

  await request("pushSubscribe", { subscription: subscription() });
  await run();
  expect(deliveries).toHaveLength(2);

  setSystemTime(new Date("2026-12-10T17:00:00.000Z"));
  await run();
  expect(deliveries).toHaveLength(4);
  expect(requests[2].payload.notification.body).toBe(
    "今日有 1 堂課尚未完成點名。"
  );
  setSystemTime(new Date("2026-12-11T17:00:00.000Z"));
  await run();
  expect(deliveries).toHaveLength(4);
});
