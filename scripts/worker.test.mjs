import { test } from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { Miniflare } from "miniflare";
import { betterAuth } from "better-auth/minimal";
import { testUtils } from "better-auth/plugins";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import { generateVAPIDKeys } from "web-push";
import { decrypt } from "http_ece";
import * as schema from "../server/auth-schema.ts";

test("built Worker serves protected routes and broadcasts after authenticated writes", async (t) => {
  const baseURL = "https://production.edens-core.com";
  const secret = crypto.randomUUID() + crypto.randomUUID();
  const vapid = generateVAPIDKeys();
  const pushDeliveries = [];
  const pushKeys = new Map();
  const subscriptionFor = (endpoint) => {
    const privateKey = createECDH("prime256v1");
    const p256dh = privateKey.generateKeys().toString("base64url");
    const auth = randomBytes(16).toString("base64url");
    pushKeys.set(endpoint, { privateKey, authSecret: auth });
    return { endpoint, keys: { auth, p256dh } };
  };
  const config = JSON.parse(readFileSync("dist/server/wrangler.json", "utf8"));
  const files = [
    "index.js",
    ...readdirSync("dist/server/assets")
      .filter((f) => f.endsWith(".js"))
      .map((f) => "assets/" + f),
  ];
  const modules = Object.fromEntries(
    files.map((file) => [
      file,
      { type: "esm", contents: readFileSync("dist/server/" + file, "utf8") },
    ])
  );
  const mf = new Miniflare({
    enableDevRegistry: false,
    workers: [
      {
        dev: {
          outboundService: {
            type: "fetcher",
            async handler(request) {
              const encrypted = Buffer.from(await request.arrayBuffer());
              pushDeliveries.push({
                url: request.url,
                method: request.method,
                encoding: request.headers.get("content-encoding"),
                size: encrypted.byteLength,
                payload: JSON.parse(
                  decrypt(encrypted, pushKeys.get(request.url))
                ),
              });
              return new Response(null, { status: 201 });
            },
          },
        },
        config: {
          name: "edens-test",
          manifest: { mainModule: "index.js", modules },
          compatibilityDate: config.compatibility_date,
          compatibilityFlags: config.compatibility_flags,
          env: {
            DB: { type: "d1", id: "DB" },
            PHOTOS: { type: "r2", name: "photos" },
            EVENTS: {
              type: "durable-object",
              worker: "edens-test",
              exportName: "CrewEvents",
            },
            BETTER_AUTH_URL: { type: "text", value: baseURL },
            BETTER_AUTH_SECRET: { type: "text", value: secret },
            AUTH_GOOGLE_ID: { type: "text", value: "mock" },
            AUTH_GOOGLE_SECRET: { type: "text", value: "mock" },
            WEB_PUSH_SUBJECT: {
              type: "text",
              value: "mailto:push@example.org",
            },
            WEB_PUSH_PUBLIC_KEY: { type: "text", value: vapid.publicKey },
            WEB_PUSH_PRIVATE_KEY: { type: "text", value: vapid.privateKey },
          },
          exports: {
            CrewEvents: { type: "durable-object", storage: "sqlite" },
          },
        },
      },
    ],
  });
  t.after(() => mf.dispose());
  const db = await mf.getD1Database("DB");
  for (const file of readdirSync("migrations")
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    const sql = readFileSync("migrations/" + file, "utf8");
    await db.batch(
      sql
        .split(";")
        .filter((s) => s.trim())
        .map((s) => db.prepare(s))
    );
  }
  const get = (path, init) =>
    mf.dispatchFetch(baseURL + path, { redirect: "manual", ...init });
  const oldOrigin = "https://edens-production.jkclee123.workers.dev";
  const legacy = (path, method = "GET") =>
    mf.dispatchFetch(oldOrigin + path, { method, redirect: "manual" });
  const deepLink = "/cdf/attendance?date=2026-12-24";
  const moved = await legacy(deepLink);
  assert.equal(moved.status, 302);
  assert.equal(moved.headers.get("location"), baseURL + deepLink);
  assert.equal(moved.headers.get("cache-control"), "no-store");
  assert.equal(
    (await legacy("//other.example/path", "HEAD")).headers.get("location"),
    baseURL + "//other.example/path"
  );
  assert.equal((await legacy("/api/cdf")).status, 401);
  assert.notEqual((await legacy("/todo", "POST")).status, 302);
  const login = await get("/cdf/attendance?date=2026-12-24");
  assert.equal(login.status, 307);
  assert.equal(
    new URL(login.headers.get("location"), baseURL).searchParams.get(
      "callbackUrl"
    ),
    "/cdf/attendance?date=2026-12-24"
  );
  assert.equal((await get("/api/cdf")).status, 401);
  assert.equal((await get("/guest/inventory")).status, 200);
  const google = await get("/api/auth/sign-in/social", {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: baseURL },
    body: JSON.stringify({ provider: "google", callbackURL: "/todo" }),
  });
  assert.equal(google.status, 200);
  assert.equal(
    new URL((await google.json()).url).hostname,
    "accounts.google.com"
  );
  const email = "member@example.org";
  await db
    .prepare("INSERT INTO crewEmails VALUES ('crew',1,?,?,1,0)")
    .bind(email, email)
    .run();
  await db
    .prepare("INSERT INTO users VALUES ('profile',1,?,?,'Member',NULL,1,1)")
    .bind(email, email)
    .run();
  const auth = betterAuth({
    baseURL,
    secret,
    database: drizzleAdapter(drizzle(db, { schema }), {
      provider: "sqlite",
      schema,
    }),
    plugins: [testUtils()],
  });
  const helpers = (await auth.$context).test;
  const user = await helpers.saveUser(
    helpers.createUser({ email, emailVerified: true })
  );
  const session = await helpers.login({ userId: user.id });
  const headers = { Cookie: session.headers.get("cookie"), Origin: baseURL };
  const page = await get("/todo", { headers });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /待辦事項/);
  // Let Safari reserve the home indicator area outside the app viewport.
  assert.doesNotMatch(html, /<meta[^>]*viewport-fit=cover/i);
  assert.match(
    html,
    /<meta[^>]*name="apple-mobile-web-app-status-bar-style"[^>]*content="default"/i
  );
  const post = (path, body, origin = baseURL) =>
    get(path, {
      method: "POST",
      headers: {
        ...headers,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const create = "/api/data/todos.create";
  assert.equal(
    (await post(create, { name: "Wrong origin" }, "https://outside.example"))
      .status,
    403
  );
  const connection = await get("/api/events", {
    headers: { ...headers, Upgrade: "websocket" },
  });
  assert.equal(connection.status, 101);
  const socket = connection.webSocket;
  socket.accept();
  const signal = new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("No invalidation received")),
      4000
    );
    socket.addEventListener(
      "message",
      (e) => {
        clearTimeout(timeout);
        resolve(e.data);
      },
      { once: true }
    );
  });
  const reminderDate = Date.parse("2026-12-25T15:59:59.999Z");
  const saved = await post(create, {
    name: "Worker smoke test",
    userEmail: "other@example.org",
    assigneeId: "profile",
    reminderDate,
    reminderTime: "21:05",
  });
  assert.equal(saved.status, 200);
  assert.equal(await signal, "changed");
  socket.close();
  const list = await (await post("/api/data/todos.list", {})).json();
  assert.equal(list.groups.NOT_STARTED[0].createdByUserId, "profile");
  assert.equal(list.groups.NOT_STARTED[0].reminderDate, reminderDate);
  assert.equal(list.groups.NOT_STARTED[0].reminderTime, "21:05");
  for (const path of [
    "/inventory",
    "/notice",
    "/settings/profile",
    "/settings/locations",
    "/settings/location-order",
    "/cdf/attendance",
    "/cdf/schedule",
    "/cdf/hours",
    "/cdf/students/S1",
    "/cdf/teachers/T1",
  ]) {
    const response = await get(path, { headers });
    assert.equal(response.status, 200, path);
    await response.text();
  }
  const id = list.groups.NOT_STARTED[0]._id;
  const upload = await (
    await post("/api/data/todos.generateUploadUrl", {})
  ).json();
  const photo = readFileSync("public/icons/icon-192.png");
  const uploaded = await get(upload, {
    method: "POST",
    headers: { ...headers, "Content-Type": "image/png" },
    body: photo,
  });
  const { storageId } = await uploaded.json();
  assert.equal(
    (await post("/api/data/todos.setPhoto", { id, storageId })).status,
    200
  );
  assert.equal((await get(upload)).status, 401);
  const received = await get(upload, { headers });
  assert.equal(received.status, 200);
  assert.deepEqual(Buffer.from(await received.arrayBuffer()), photo);
  assert.equal((await post("/api/data/todos.removePhoto", { id })).status, 200);
  assert.equal((await get(upload, { headers })).status, 404);
  const abandoned = await (
    await post("/api/data/todos.generateUploadUrl", {})
  ).json();
  const unused = await get(abandoned, {
    method: "POST",
    headers: { ...headers, "Content-Type": "image/png" },
    body: photo,
  });
  const { storageId: unusedId } = await unused.json();
  await db
    .prepare("UPDATE todoPhotoUploads SET expiresAt=0 WHERE photoId=?")
    .bind(unusedId)
    .run();
  const bucket = await mf.getR2Bucket("PHOTOS");
  assert.ok(await bucket.head(unusedId));
  const worker = await mf.getWorker();
  const scheduledTime = Date.parse("2026-12-24T23:00:00Z");
  await worker.scheduled({ cron: "* * * * *", scheduledTime });
  assert.ok(await bucket.head(unusedId));
  await worker.scheduled({ cron: "0 23 * * *", scheduledTime });
  assert.equal(await bucket.head(unusedId), null);
  const push = await post("/api/push", { operation: "pushSettings" });
  assert.equal(push.status, 200);
  assert.deepEqual(await push.json(), {
    publicKey: vapid.publicKey,
    todo: false,
    cdf: false,
  });
  const endpoint = "https://fcm.googleapis.com/fcm/send/device";
  assert.equal(
    (
      await post("/api/push", {
        operation: "pushSubscribe",
        kind: "todo",
        subscription: subscriptionFor(endpoint),
      })
    ).status,
    200
  );
  const deviceSettings = await post("/api/push", {
    operation: "pushSettings",
    endpoint,
  });
  assert.deepEqual(await deviceSettings.json(), {
    publicKey: vapid.publicKey,
    todo: true,
    cdf: false,
  });
  const update = "/api/data/todos.update";
  assert.equal(
    (await post(update, { id, reminderDate, reminderTime: "21:06" })).status,
    200
  );
  assert.equal(
    (await (await post("/api/data/todos.getById", { id })).json()).reminderTime,
    "21:06"
  );
  const otherEmail = "other@example.org";
  const appleEndpoint = "https://web.push.apple.com/second-device";
  const otherEndpoint = "https://fcm.googleapis.com/fcm/send/other-device";
  assert.equal(
    (
      await post("/api/push", {
        operation: "pushSubscribe",
        kind: "todo",
        subscription: subscriptionFor(appleEndpoint),
      })
    ).status,
    200
  );
  const otherSubscription = subscriptionFor(otherEndpoint);
  const seedTodo = (
    todoId,
    name,
    assigneeId,
    time,
    status = "NOT_STARTED",
    active = 1
  ) =>
    db
      .prepare(
        `INSERT INTO todos (
          _id, _creationTime, name, status, reminderDate, reminderTime,
          assigneeId, isActive, createdAt, updatedAt, createdByUserId, createdByEmail
        ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, 1, 1, 'profile', ?)`
      )
      .bind(
        todoId,
        name,
        status,
        reminderDate,
        time,
        assigneeId,
        active,
        email
      );
  const oversized = '"🧪\\'.repeat(125);
  await db.batch([
    db
      .prepare("INSERT INTO crewEmails VALUES ('other-crew',1,?,?,1,0)")
      .bind(otherEmail, otherEmail),
    db
      .prepare(
        "INSERT INTO users VALUES ('other-profile',1,?,?,'Other',NULL,1,1)"
      )
      .bind(otherEmail, otherEmail),
    db
      .prepare(
        `INSERT INTO push_subscriptions (email, endpoint, p256dh, auth_key, todo_enabled)
       VALUES (?, ?, ?, ?, 1)`
      )
      .bind(
        otherEmail,
        otherEndpoint,
        otherSubscription.keys.p256dh,
        otherSubscription.keys.auth
      ),
    seedTodo("second", "第二項", "profile", "21:06"),
    seedTodo("first", "第一項\n續行", "profile", "21:06"),
    seedTodo("other", "Other assignee’s task", "other-profile", "21:06"),
    seedTodo("done", "Completed", "profile", "21:06", "DONE"),
    seedTodo("inactive", "Inactive", "profile", "21:06", "NOT_STARTED", 0),
    seedTodo("large-a", oversized, "profile", "21:07"),
    seedTodo("large-b", oversized, "profile", "21:07"),
  ]);
  const tick = (utc) =>
    worker.scheduled({ cron: "* * * * *", scheduledTime: Date.parse(utc) });
  await tick("2026-12-25T13:05:00Z");
  assert.equal(pushDeliveries.length, 0);
  await tick("2026-12-25T13:06:00Z");
  await tick("2026-12-25T13:06:00Z");
  assert.equal(pushDeliveries.length, 3);
  const payloads = new Map(
    pushDeliveries.map(({ url, payload }) => [url, payload])
  );
  const notification = {
    title: "喂靚仔，",
    body: "第一項 續行\n第二項\nWorker smoke test",
    navigate: baseURL + "/todo",
  };
  assert.deepEqual(payloads.get(endpoint), notification);
  assert.deepEqual(payloads.get(appleEndpoint), {
    ...notification,
    web_push: 8030,
    notification,
  });
  assert.deepEqual(payloads.get(otherEndpoint), {
    ...notification,
    body: "Other assignee’s task",
  });
  for (const delivery of pushDeliveries) {
    assert.equal(delivery.method, "POST");
    assert.equal(delivery.encoding, "aes128gcm");
  }
  await tick("2026-12-25T13:07:00Z");
  assert.equal(pushDeliveries.length, 5);
  const longApple = pushDeliveries
    .slice(3)
    .find(({ url }) => url === appleEndpoint);
  assert.ok(longApple);
  assert.ok(longApple.size <= 4096);
  assert.ok(longApple.payload.body.startsWith(oversized + "\n"));
  assert.ok(longApple.payload.body.endsWith("…"));
  assert.ok(longApple.payload.body.isWellFormed());
  assert.equal(longApple.payload.notification.body, longApple.payload.body);

  assert.equal(
    (await post("/api/push", { operation: "pushTest", endpoint })).status,
    200
  );
  assert.deepEqual(pushDeliveries.at(-1).payload, {
    title: "EDENS 通知測試",
    body: "已收到推播測試。",
    navigate: baseURL + "/todo",
  });
  const countClaims = () =>
    db.prepare("SELECT COUNT(*) AS total FROM push_todo_claims").first("total");
  const dailyCleanup = (utc) =>
    worker.scheduled({ cron: "0 23 * * *", scheduledTime: Date.parse(utc) });
  await dailyCleanup("2026-12-25T23:00:00Z");
  assert.equal(await countClaims(), 5);
  await dailyCleanup("2027-01-01T23:00:00Z");
  assert.equal(await countClaims(), 0);
  assert.equal((await post(update, { id, reminderDate: null })).status, 200);
  assert.deepEqual(
    await db
      .prepare("SELECT reminderDate, reminderTime FROM todos WHERE _id = ?")
      .bind(id)
      .first(),
    { reminderDate: null, reminderTime: null }
  );
  await db.prepare("DELETE FROM crewEmails").run();
  assert.equal((await post("/api/data/todos.list", {})).status, 401);
});
