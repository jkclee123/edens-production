import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { createECDH, randomBytes } from "node:crypto";
import { CDF_OWNER_EMAIL as owner } from "../lib/cdf/editor";

const { generateRequestDetails, generateVAPIDKeys } = await import("web-push");
mock.module("web-push", () => ({
  generateRequestDetails(subscription, payload, options) {
    deliveries.push({
      endpoint: subscription.endpoint,
      payload: JSON.parse(payload),
      ttl: options.TTL,
    });
    return generateRequestDetails(subscription, payload, options);
  },
}));

const countIncomplete = mock(async () => 2);
mock.module("../server/cdf", () => ({ countIncomplete }));
const { handlePush, scheduledPush } = await import("../server/push");

const crew = "crew@example.org";
const apple = "https://web.push.apple.com/push/one";
const google = "https://fcm.googleapis.com/fcm/send/two";
const mozilla = "https://updates.push.services.mozilla.com/wpush/v2/three";
const ecdh = createECDH("prime256v1");
const keys = {
  auth: randomBytes(16).toString("base64url"),
  p256dh: ecdh.generateKeys().toString("base64url"),
};
const vapid = generateVAPIDKeys();
const originalFetch = globalThis.fetch;
const saturday = Date.parse("2026-12-11T23:00:00Z");
const saturdayCdf = Date.parse("2026-12-12T07:30:00Z");
const minuteCron = "* * * * *";
let sqlite;
let env;
let deliveries;

function prepare(sql, bindings = []) {
  return {
    bind: (...args) => prepare(sql, args),
    first: () => sqlite.query(sql).get(...bindings),
    all: () => ({ results: sqlite.query(sql).all(...bindings) }),
    run: () => ({ meta: sqlite.query(sql).run(...bindings) }),
  };
}

function addTodo(
  id,
  recipient,
  date = saturday,
  status = "NOT_STARTED",
  active = 1,
  time = null
) {
  sqlite
    .query(
      `INSERT INTO todos (_id, _creationTime, name, status, reminderDate, reminderTime, assigneeId, isActive,
      createdAt, updatedAt, createdByUserId, createdByEmail)
     VALUES (?, 0, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
    )
    .run(id, id, status, date, time, recipient, active, "user", crew);
}

function api(email, operation) {
  return handlePush(
    new Request("https://crew.example.org/api/push", {
      method: "POST",
      body: JSON.stringify(operation),
    }),
    env,
    email
  );
}

function subscribe(email, endpoint, kind = "todo", subscriptionKeys = keys) {
  return api(email, {
    operation: "pushSubscribe",
    kind,
    subscription: { endpoint, keys: subscriptionKeys },
  });
}

function settings(email, endpoint) {
  return api(email, { operation: "pushSettings", endpoint }).then((response) =>
    response.json()
  );
}

function migrate(db, file) {
  db.exec(
    readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8")
  );
}

beforeEach(() => {
  sqlite = new Database(":memory:");
  for (const migration of [
    "0001_crew.sql",
    "0003_push.sql",
    "0005_push_todo_time.sql",
    "0006_todo_reminders.sql",
  ])
    migrate(sqlite, migration);
  sqlite
    .query(
      "INSERT INTO crewEmails (_id, _creationTime, email, normalizedEmail, createdAt) VALUES (?, 0, ?, ?, 0)"
    )
    .run("crew", crew, crew);
  sqlite
    .query(
      "INSERT INTO crewEmails (_id, _creationTime, email, normalizedEmail, createdAt) VALUES (?, 0, ?, ?, 0)"
    )
    .run("owner", owner, owner);
  sqlite
    .query(
      "INSERT INTO users (_id, _creationTime, email, normalizedEmail, name, createdAt, lastSeenAt) VALUES (?, 0, ?, ?, ?, 0, 0)"
    )
    .run("user", crew, crew, "Crew");
  env = {
    DB: {
      prepare,
      batch: sqlite.transaction((statements) =>
        statements.map((statement) => statement.all())
      ),
    },
    BETTER_AUTH_URL: "https://crew.example.org/api/auth",
    WEB_PUSH_SUBJECT: "mailto:push@crew.example.org",
    WEB_PUSH_PUBLIC_KEY: vapid.publicKey,
    WEB_PUSH_PRIVATE_KEY: vapid.privateKey,
  };
  deliveries = [];
  globalThis.fetch = mock(async (url, options) => {
    expect(options.redirect).toBe("manual");
    expect(options.method).toBe("POST");
    expect(options.body.byteLength).toBeGreaterThan(0);
    return new Response(null, { status: 201 });
  });
  countIncomplete.mockClear();
  countIncomplete.mockResolvedValue(2);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  sqlite.close();
});

test("migration preserves the previous Worker's subscription fields and accepts date-only writes", () => {
  using db = new Database(":memory:");
  migrate(db, "0001_crew.sql");
  migrate(db, "0003_push.sql");
  db.query(
    `INSERT INTO push_subscriptions
       (email, endpoint, p256dh, auth_key, todo_enabled, cdf_enabled, last_todo_reminder_date, last_cdf_reminder_date)
     VALUES (?, ?, ?, ?, 1, 1, '2026-12-12', '2026-12-11')`
  ).run(owner, apple, keys.p256dh, keys.auth);
  migrate(db, "0005_push_todo_time.sql");
  migrate(db, "0006_todo_reminders.sql");
  db.run("UPDATE push_subscriptions SET todo_time = '13:15'");
  expect(db.query("SELECT * FROM push_subscriptions").get()).toMatchObject({
    todo_time: "13:15",
    todo_enabled: 1,
    cdf_enabled: 1,
    last_todo_reminder_date: "2026-12-12",
    last_cdf_reminder_date: "2026-12-11",
  });
  db.run(
    `INSERT INTO todos (_id, _creationTime, name, status, reminderDate, isActive,
       createdAt, updatedAt, createdByUserId, createdByEmail)
     VALUES ('legacy', 0, 'Legacy', 'NOT_STARTED', ?, 1, 0, 0, 'user', ?)`,
    [saturday, crew]
  );
  expect(
    db.query("SELECT reminderDate, reminderTime FROM todos").get()
  ).toEqual({
    reminderDate: saturday,
    reminderTime: null,
  });
});

test("settings return device opt-ins and the obsolete Todo time operation is rejected", async () => {
  await subscribe(crew, google);
  expect(
    (
      await api(crew, {
        operation: "pushTodoTime",
        endpoint: google,
        todoTime: "13:15",
      })
    ).status
  ).toBe(400);
  expect(await settings(crew, google)).toEqual({
    publicKey: vapid.publicKey,
    todo: true,
    cdf: false,
  });
  expect(deliveries).toHaveLength(0);
});

test("keeps independent opt-ins by account and device and enforces CDF ownership", async () => {
  expect((await subscribe(crew, google, "cdf")).status).toBe(403);
  expect((await subscribe(owner.toUpperCase(), apple, "cdf")).ok).toBe(true);
  expect((await subscribe(owner, apple)).ok).toBe(true);
  expect((await subscribe(owner, google)).ok).toBe(true);
  expect((await subscribe(crew, apple)).status).toBe(409);
  expect(await settings(crew, apple)).toMatchObject({
    todo: false,
    cdf: false,
  });
  expect(
    (await api(crew, { operation: "pushTest", endpoint: apple })).status
  ).toBe(404);
  expect(
    (await api(crew, { operation: "pushUnsubscribe", endpoint: apple })).ok
  ).toBe(true);
  expect(await settings(owner, apple)).toMatchObject({ todo: true, cdf: true });

  expect(
    await api(owner, {
      operation: "pushUnsubscribe",
      endpoint: apple,
      kind: "todo",
    }).then((response) => response.json())
  ).toEqual({ ok: true, todo: false, cdf: true });
  expect(await settings(owner, google)).toMatchObject({
    todo: true,
    cdf: false,
  });
  expect(
    (await api(owner, { operation: "pushUnsubscribe", endpoint: apple })).ok
  ).toBe(true);
  expect(await settings(owner, apple)).toMatchObject({
    todo: false,
    cdf: false,
  });
});

test("rejects malformed subscriptions and disallowed destinations", async () => {
  for (const endpoint of [
    "http://fcm.googleapis.com/send",
    "https://fcm.googleapis.com.evil.example/send",
    "https://fcm.googleapis.com:443/send",
    "https://foo@fcm.googleapis.com/send",
    "https://fcm.googleapis.com\\@evil.example/send",
    "https://fcm.googleapis.com/send#secret",
    "https://push.apple.com/send",
    "https://169.254.169.254/send",
  ]) {
    expect((await subscribe(owner, endpoint)).status).toBe(400);
  }
  expect(
    (await subscribe(owner, google, "todo", { ...keys, auth: "invalid" }))
      .status
  ).toBe(400);
  const invalidPoint = Buffer.from([4, ...new Uint8Array(64)]).toString(
    "base64url"
  );
  expect(
    (await subscribe(owner, google, "todo", { ...keys, p256dh: invalidPoint }))
      .status
  ).toBe(400);
  expect((await api(owner, { operation: "invalid" })).status).toBe(400);
  expect(
    (await api(owner, { operation: "pushSettings", large: "x".repeat(8192) }))
      .status
  ).toBe(400);
  expect(globalThis.fetch).not.toHaveBeenCalled();
});

test("uses Apple declarative delivery and deletes subscriptions on expired responses", async () => {
  await subscribe(owner, apple, "cdf");
  await subscribe(owner, google);
  globalThis.fetch.mockResolvedValueOnce(new Response(null, { status: 410 }));
  expect(
    (await api(owner, { operation: "pushTest", endpoint: apple })).status
  ).toBe(502);
  expect(await settings(owner, apple)).toMatchObject({
    todo: false,
    cdf: false,
  });
  expect(
    (await api(owner, { operation: "pushTest", endpoint: google })).ok
  ).toBe(true);
  expect(deliveries).toMatchObject([
    {
      endpoint: apple,
      payload: {
        web_push: 8030,
        notification: { navigate: "https://crew.example.org/cdf/attendance" },
      },
      ttl: 300,
    },
    {
      endpoint: google,
      payload: { navigate: "https://crew.example.org/todo" },
      ttl: 300,
    },
  ]);
  expect(deliveries[1].payload.web_push).toBeUndefined();
});

test("a late expiry response preserves a replacement subscription on the same endpoint", async () => {
  await subscribe(owner, apple, "cdf");
  globalThis.fetch.mockImplementationOnce(async () => {
    await api(owner, { operation: "pushUnsubscribe", endpoint: apple });
    await subscribe(owner, apple, "cdf");
    return new Response(null, { status: 404 });
  });
  expect(
    (await api(owner, { operation: "pushTest", endpoint: apple })).status
  ).toBe(502);
  expect(await settings(owner, apple)).toMatchObject({ cdf: true });
});

test("todo reminders use the assigned member's Hong Kong day and claim each device once", async () => {
  await subscribe(crew, google);
  await subscribe(crew, mozilla);
  await subscribe(owner, apple);
  addTodo("done", "user", saturday, "DONE");
  addTodo("inactive", "user", saturday, "NOT_STARTED", 0);
  addTodo("unassigned", null);
  addTodo("yesterday", "user", saturday - 8 * 3600000);
  addTodo("tomorrow", "user", saturday + 17 * 3600000);
  await scheduledPush(minuteCron, env, saturday);
  expect(deliveries).toHaveLength(0);
  addTodo("due", "user", saturday + 16 * 3600000);
  addTodo("also-due", "user");
  await Promise.all([
    scheduledPush(minuteCron, env, saturday),
    scheduledPush(minuteCron, env, saturday),
  ]);
  expect(deliveries.map(({ endpoint }) => endpoint).sort()).toEqual(
    [google, mozilla].sort()
  );
  expect(deliveries[0].payload.navigate).toBe("https://crew.example.org/todo");
});

test("Todo delivery matches each task's scheduled minute across Hong Kong midnight", async () => {
  await subscribe(crew, google);
  await subscribe(owner, apple, "cdf");
  await subscribe(owner, apple);
  await api(owner, {
    operation: "pushUnsubscribe",
    endpoint: apple,
    kind: "todo",
  });
  sqlite
    .query(
      "INSERT INTO users (_id, _creationTime, email, normalizedEmail, name, createdAt, lastSeenAt) VALUES ('owner-user', 0, ?, ?, 'Owner', 0, 0)"
    )
    .run(owner, owner);
  const midnight = Date.parse("2026-12-11T16:00:00Z");
  addTodo("friday", "user", midnight - 1, "NOT_STARTED", 1, "23:59");
  addTodo("saturday", "user", midnight, "IN_PROGRESS", 1, "00:00");
  addTodo("saturday-later", "user", midnight, "REVIEW", 1, "00:01");
  addTodo(
    "saturday-only-cdf",
    "owner-user",
    midnight,
    "NOT_STARTED",
    1,
    "00:00"
  );
  addTodo(
    "saturday-removed-member",
    "user",
    midnight,
    "NOT_STARTED",
    1,
    "23:59"
  );

  await scheduledPush(minuteCron, env, midnight - 120_000);
  await scheduledPush("0 23 * * *", env, midnight - 60_000);
  expect(deliveries).toHaveLength(0);
  await scheduledPush(minuteCron, env, midnight - 60_000);
  await scheduledPush(minuteCron, env, midnight + 60_000);
  await scheduledPush(minuteCron, env, midnight);
  await scheduledPush(minuteCron, env, midnight + 30_000);
  await scheduledPush(minuteCron, env, midnight + 60_000);
  expect(deliveries.map(({ endpoint }) => endpoint)).toEqual([
    google,
    google,
    google,
  ]);
  expect(countIncomplete).not.toHaveBeenCalled();

  sqlite.query("DELETE FROM crewEmails WHERE normalizedEmail = ?").run(crew);
  await scheduledPush(minuteCron, env, midnight + 86_340_000);
  expect(deliveries).toHaveLength(3);
});

test("legacy and failed claims suppress only the same scheduled minute", async () => {
  await subscribe(crew, google);
  await subscribe(crew, mozilla);
  sqlite
    .query(
      "UPDATE push_subscriptions SET last_todo_reminder_date = '2026-12-12' WHERE endpoint = ?"
    )
    .run(google);
  addTodo("legacy-due", "user");
  addTodo("later", "user", saturday, "NOT_STARTED", 1, "07:01");
  globalThis.fetch.mockRejectedValueOnce(new Error("Provider timed out"));
  await scheduledPush(minuteCron, env, saturday);
  await scheduledPush(minuteCron, env, saturday);
  expect(deliveries.map(({ endpoint }) => endpoint)).toEqual([mozilla]);
  await scheduledPush(minuteCron, env, saturday + 60_000);
  expect(
    deliveries
      .slice(1)
      .map(({ endpoint }) => endpoint)
      .sort()
  ).toEqual([google, mozilla].sort());
});

test("CDF reminders are independent of todo dates and respect current owner crew membership", async () => {
  await subscribe(owner, apple, "cdf");
  await subscribe(owner, apple);
  await subscribe(crew, google);
  sqlite
    .query("UPDATE push_subscriptions SET cdf_enabled = 1 WHERE email = ?")
    .run(crew);
  sqlite
    .query(
      "UPDATE push_subscriptions SET last_todo_reminder_date = '2026-12-12' WHERE email = ?"
    )
    .run(owner);
  countIncomplete.mockResolvedValueOnce(0);
  await scheduledPush("30 7 * * SAT,SUN", env, saturdayCdf);
  expect(deliveries).toHaveLength(0);
  await scheduledPush("30 7 * * SAT,SUN", env, saturdayCdf);
  await scheduledPush("30 7 * * SAT,SUN", env, saturdayCdf);
  expect(countIncomplete).toHaveBeenCalledWith(env.DB, "2026-12-12");
  expect(deliveries).toHaveLength(1);
  expect(deliveries[0]).toMatchObject({
    endpoint: apple,
    payload: {
      notification: {
        body: "今日有 2 堂課尚未完成點名。",
        navigate: "https://crew.example.org/cdf/attendance?date=2026-12-12",
      },
    },
  });

  await scheduledPush(
    "30 11 * * MON-FRI",
    env,
    Date.parse("2026-12-14T11:30:00Z")
  );
  expect(deliveries).toHaveLength(2);
  expect(deliveries[1].payload.navigate).toBe(
    "https://crew.example.org/cdf/attendance?date=2026-12-14"
  );

  sqlite.query("DELETE FROM crewEmails WHERE normalizedEmail = ?").run(owner);
  await scheduledPush(
    "30 11 * * MON-FRI",
    env,
    Date.parse("2026-12-15T11:30:00Z")
  );
  expect(deliveries).toHaveLength(2);
});
