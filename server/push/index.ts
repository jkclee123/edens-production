import type { D1Database } from "@cloudflare/workers-types";
import { generateRequestDetails } from "web-push";
import { z } from "zod";
import { CDF_OWNER_EMAIL } from "../../lib/cdf/editor";
import { normalizeEmail } from "../../lib/normalizeEmail";
import { countIncomplete } from "../cdf";

export interface PushEnv {
  DB: D1Database;
  BETTER_AUTH_URL: string;
  WEB_PUSH_SUBJECT: string;
  WEB_PUSH_PUBLIC_KEY: string;
  WEB_PUSH_PRIVATE_KEY: string;
}

type Device = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth_key: string;
  todo_enabled: number;
  cdf_enabled: number;
};

type DueTodo = { email: string; name: string };

const dueTodos = `SELECT users.normalizedEmail AS email, todos.name,
                        todos.createdAt, todos._id
                 FROM todos
                 JOIN users ON users._id = todos.assigneeId
                 JOIN crewEmails ON crewEmails.normalizedEmail = users.normalizedEmail
                 WHERE todos.isActive = 1 AND todos.status <> 'DONE'
                   AND todos.assigneeId IS NOT NULL
                   AND COALESCE(todos.reminderTime, '07:00') = ?
                   AND todos.reminderDate >= ? AND todos.reminderDate < ?`;

function todoReminderBodies(todos: DueTodo[]) {
  // Apple includes two copies of the body. Leave room for metadata and encryption.
  const maxBytes = 1500;
  const encoder = new TextEncoder();
  const escapedBytes = (value: string) =>
    encoder.encode(JSON.stringify(value)).byteLength - 2;
  const ellipsis = "…";
  const bodies = new Map<string, { text: string; remaining: number }>();
  for (const { email, name } of todos) {
    let body = bodies.get(email);
    if (!body) {
      body = { text: "", remaining: maxBytes - escapedBytes(ellipsis) };
      bodies.set(email, body);
    }
    if (body.remaining < 0) continue;

    const line =
      (body.text ? "\n" : "") + name.replace(/[\r\n\u2028\u2029]+/g, " ");
    const size = escapedBytes(line);
    if (size <= body.remaining) {
      body.text += line;
      body.remaining -= size;
      continue;
    }
    for (const character of line) {
      const size = escapedBytes(character);
      if (size > body.remaining) break;
      body.text += character;
      body.remaining -= size;
    }
    body.text += ellipsis;
    body.remaining = -1;
  }
  return bodies;
}

const endpointField = z.string().max(4096);
const kindField = z.enum(["todo", "cdf"]);
const authKey = /^[A-Za-z0-9_-]{22}$/;
const publicKey = /^B[A-Za-z0-9_-]{86}$/;
const privateKey = /^[A-Za-z0-9_-]{43}$/;
const operationSchema = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("pushSettings"),
    endpoint: endpointField.optional(),
  }),
  z.object({
    operation: z.literal("pushSubscribe"),
    kind: kindField,
    subscription: z.object({
      endpoint: endpointField,
      keys: z.object({
        auth: z.string().regex(authKey),
        p256dh: z.string().regex(publicKey),
      }),
    }),
  }),
  z.object({
    operation: z.literal("pushUnsubscribe"),
    endpoint: endpointField,
    kind: kindField.optional(),
  }),
  z.object({ operation: z.literal("pushTest"), endpoint: endpointField }),
]);

const invalid = "推播訂閱資料無效。";
const unavailable = "暫時未能處理推播提醒，請稍後再試。";

function json(data: object, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function error(message: string, status: number) {
  return json({ error: message }, status);
}

function providerEndpoint(endpoint: string) {
  if (
    endpoint.length > 4096 ||
    /[\s\\#]/.test(endpoint) ||
    !endpoint.startsWith("https://")
  )
    return null;
  try {
    const url = new URL(endpoint);
    // Require the same authority before and after parsing, including omission of any port.
    if (endpoint.slice(8).split(/[/?]/, 1)[0] !== url.hostname) return null;
    const host = url.hostname;
    const apple = host.endsWith(".push.apple.com");
    if (
      apple ||
      host === "fcm.googleapis.com" ||
      host === "updates.push.services.mozilla.com" ||
      host.endsWith(".notify.windows.com")
    ) {
      return { url, apple };
    }
  } catch {
    return null;
  }
  return null;
}

function getConfig(env: PushEnv) {
  const {
    WEB_PUSH_SUBJECT: subject,
    WEB_PUSH_PUBLIC_KEY: applicationKey,
    WEB_PUSH_PRIVATE_KEY: secret,
  } = env;
  if (!subject || !publicKey.test(applicationKey) || !privateKey.test(secret))
    return null;
  try {
    const url = new URL(env.BETTER_AUTH_URL);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return {
      origin: url.origin,
      vapidDetails: { subject, publicKey: applicationKey, privateKey: secret },
    };
  } catch {
    return null;
  }
}

async function readOperation(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 8192) return null;
      body += decoder.decode(value, { stream: true });
    }
    const result = operationSchema.safeParse(
      JSON.parse(body + decoder.decode())
    );
    return result.success ? result.data : null;
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function lookup(db: D1Database, email: string, endpoint: string) {
  return db
    .prepare(
      "SELECT * FROM push_subscriptions WHERE email = ? AND endpoint = ?"
    )
    .bind(email, endpoint)
    .first<Device>();
}

async function deliver(
  env: PushEnv,
  config: NonNullable<ReturnType<typeof getConfig>>,
  device: Device,
  title: string,
  body: string,
  path: string,
  ttl: number
) {
  const endpoint = providerEndpoint(device.endpoint);
  if (!endpoint) return false;
  const navigate = new URL(path, config.origin).href;
  const notification = { title, body, navigate };
  const payload = JSON.stringify(
    endpoint.apple
      ? { ...notification, web_push: 8030, notification }
      : notification
  );

  try {
    const details = generateRequestDetails(
      {
        endpoint: endpoint.url.href,
        keys: { auth: device.auth_key, p256dh: device.p256dh },
      },
      payload,
      { vapidDetails: config.vapidDetails, TTL: ttl, urgency: "normal" }
    );
    const response = await fetch(endpoint.url.href, {
      method: details.method,
      headers: Object.entries(details.headers).map(
        ([name, value]): [string, string] => [name, String(value)]
      ),
      body: details.body ? new Uint8Array(details.body) : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 404 || response.status === 410) {
      await env.DB.prepare(
        "DELETE FROM push_subscriptions WHERE id = ? AND auth_key = ? AND p256dh = ?"
      )
        .bind(device.id, device.auth_key, device.p256dh)
        .run();
    } else if (!response.ok) {
      console.warn("Push provider rejected delivery", response.status);
    }
    return response.ok;
  } catch {
    console.warn("Push delivery failed");
    return false;
  }
}

export async function handlePush(
  request: Request,
  env: PushEnv,
  email: string
): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }
  const operation = await readOperation(request);
  if (!operation) return error(invalid, 400);

  const actor = normalizeEmail(email);
  const isOwner = actor === CDF_OWNER_EMAIL;
  if ("kind" in operation && operation.kind === "cdf" && !isOwner) {
    return error("只有帳戶擁有人可以設定 CDF 點名提醒。", 403);
  }

  const input =
    operation.operation === "pushSubscribe"
      ? operation.subscription.endpoint
      : operation.endpoint;
  const endpoint =
    input === undefined ? undefined : providerEndpoint(input)?.url.href;
  if (input !== undefined && endpoint === undefined) return error(invalid, 400);
  const config = getConfig(env);

  if (operation.operation === "pushSettings") {
    const device = endpoint ? await lookup(env.DB, actor, endpoint) : null;
    return json({
      publicKey: config?.vapidDetails.publicKey ?? null,
      todo: device?.todo_enabled === 1,
      cdf: isOwner && device?.cdf_enabled === 1,
    });
  }
  if (!endpoint) return error(invalid, 400);

  if (operation.operation === "pushSubscribe") {
    if (!config) return error(unavailable, 503);
    const { keys } = operation.subscription;
    try {
      const point = Uint8Array.from(
        atob(keys.p256dh.replace(/-/g, "+").replace(/_/g, "/")),
        (byte) => byte.charCodeAt(0)
      );
      await crypto.subtle.importKey(
        "raw",
        point,
        { name: "ECDH", namedCurve: "P-256" },
        false,
        []
      );
    } catch {
      return error(invalid, 400);
    }
    const column = operation.kind === "todo" ? "todo_enabled" : "cdf_enabled";
    const result = await env.DB.prepare(
      `INSERT INTO push_subscriptions (email, endpoint, p256dh, auth_key, ${column})
       VALUES (?, ?, ?, ?, 1)
       ON CONFLICT (endpoint) DO UPDATE
       SET p256dh = excluded.p256dh, auth_key = excluded.auth_key, ${column} = 1
       WHERE push_subscriptions.email = excluded.email`
    )
      .bind(actor, endpoint, keys.p256dh, keys.auth)
      .run();
    if (result.meta.changes === 0) return error(unavailable, 409);
    return json({ ok: true });
  }

  if (operation.operation === "pushUnsubscribe") {
    if (!operation.kind) {
      await env.DB.prepare(
        "DELETE FROM push_subscriptions WHERE email = ? AND endpoint = ?"
      )
        .bind(actor, endpoint)
        .run();
      return json({ ok: true, todo: false, cdf: false });
    }
    const column = operation.kind === "todo" ? "todo_enabled" : "cdf_enabled";
    const [updated] = await env.DB.batch<
      Pick<Device, "todo_enabled" | "cdf_enabled">
    >([
      env.DB.prepare(
        `UPDATE push_subscriptions SET ${column} = 0 WHERE email = ? AND endpoint = ?
         RETURNING todo_enabled, cdf_enabled`
      ).bind(actor, endpoint),
      env.DB.prepare(
        "DELETE FROM push_subscriptions WHERE email = ? AND endpoint = ? AND todo_enabled = 0 AND cdf_enabled = 0"
      ).bind(actor, endpoint),
    ]);
    const device = updated.results[0];
    return json({
      ok: true,
      todo: device?.todo_enabled === 1,
      cdf: isOwner && device?.cdf_enabled === 1,
    });
  }

  const device = await lookup(env.DB, actor, endpoint);
  if (!device || !(device.todo_enabled || (isOwner && device.cdf_enabled))) {
    return error("此裝置尚未開啟推播提醒。", 404);
  }
  if (!config) return error(unavailable, 503);
  const delivered = await deliver(
    env,
    config,
    device,
    "EDENS 通知測試",
    "已收到推播測試。",
    device.todo_enabled ? "/todo" : "/cdf/attendance",
    300
  );
  return delivered ? json({ ok: true }) : error("暫時未能發送測試通知。", 502);
}

function hongKongDay(scheduledTime: number) {
  const offset = 8 * 60 * 60 * 1000;
  const localTime = new Date(scheduledTime + offset).toISOString();
  const date = localTime.slice(0, 10);
  const start = Date.parse(date) - offset;
  return {
    date,
    time: localTime.slice(11, 16),
    start,
    end: start + 24 * 60 * 60 * 1000,
  };
}

export async function scheduledPush(
  cron: string,
  env: PushEnv,
  scheduledTime: number
): Promise<void> {
  const config = getConfig(env);
  if (!config) return;
  if (
    cron !== "* * * * *" &&
    cron !== "30 11 * * MON-FRI" &&
    cron !== "30 7 * * SAT,SUN"
  )
    return;

  const { date, time, start, end } = hongKongDay(scheduledTime);
  const db = env.DB;
  let deliveries: { device: Device; title: string; body: string; path: string }[];
  // Claim before sending since a timed-out provider request may already have been accepted.
  if (cron === "* * * * *") {
    // Honor the previous Worker's daily claim at the legacy device time.
    const token = crypto.randomUUID();
    const [, claimed, due] = await db.batch([
      db
        .prepare(
          `INSERT INTO push_todo_claims (subscription_id, scheduled_minute, token)
         SELECT id, ?, ? FROM push_subscriptions
         WHERE todo_enabled = 1
           AND (last_todo_reminder_date IS NOT ? OR todo_time <> ?)
           AND email IN (SELECT email FROM (${dueTodos}))
         ON CONFLICT (subscription_id, scheduled_minute) DO NOTHING`
        )
        .bind(
          Math.floor(scheduledTime / 60_000),
          token,
          date,
          time,
          time,
          start,
          end
        ),
      db
        .prepare(
          `SELECT subscription.* FROM push_todo_claims AS claim
         JOIN push_subscriptions AS subscription ON subscription.id = claim.subscription_id
         WHERE claim.token = ?`
        )
        .bind(token),
      db
        .prepare(
          `SELECT email, name FROM (${dueTodos}) AS due
           WHERE EXISTS (
             SELECT 1 FROM push_todo_claims AS claim
             JOIN push_subscriptions AS subscription ON subscription.id = claim.subscription_id
             WHERE claim.token = ? AND subscription.email = due.email
           )
           ORDER BY due.createdAt, due._id`
        )
        .bind(time, start, end, token),
    ]);
    const bodies = todoReminderBodies(due.results as DueTodo[]);
    deliveries = (claimed.results as (Device & { email: string })[]).flatMap(
      (device) => {
        const body = bodies.get(device.email);
        return body
          ? [{ device, title: "喂靚仔，", body: body.text, path: "/todo" }]
          : [];
      }
    );
  } else {
    const count = await countIncomplete(db, date);
    if (count === 0) return;
    const claim = await db
      .prepare(
        `UPDATE push_subscriptions SET last_cdf_reminder_date = ?
       WHERE cdf_enabled = 1 AND email = ?
       AND (last_cdf_reminder_date IS NULL OR last_cdf_reminder_date < ?)
       AND EXISTS (SELECT 1 FROM crewEmails WHERE normalizedEmail = push_subscriptions.email)
       RETURNING *`
      )
      .bind(date, CDF_OWNER_EMAIL, date)
      .all<Device>();
    deliveries = claim.results.map((device) => ({
      device,
      title: "CDF 點名提醒",
      body: `今日有 ${count} 堂課尚未完成點名。`,
      path: `/cdf/attendance?date=${date}`,
    }));
  }

  for (let index = 0; index < deliveries.length; index += 6) {
    await Promise.all(
      deliveries
        .slice(index, index + 6)
        .map(({ device, title, body, path }) =>
          deliver(env, config, device, title, body, path, 3 * 60 * 60)
        )
    );
  }
}
