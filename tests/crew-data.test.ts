import type { D1Database, R2Bucket } from "@cloudflare/workers-types";
import { expect, mock, test } from "bun:test";
import { Database, type SQLQueryBindings } from "bun:sqlite";
import { handleCrew, isCrewEmailAllowed } from "../server/crew";

const migrations = await Promise.all(
  ["0001_crew.sql", "0003_push.sql", "0006_todo_reminders.sql"].map((name) =>
    Bun.file(new URL(`../migrations/${name}`, import.meta.url)).text()
  )
);
const alice = "Alice@example.com";
const bob = "bob@example.com";

interface InventoryList {
  totalCount: number;
  groups: { location: { _id: string } | null; items: object[] }[];
}
type LocationOrders = { order: number | null }[];
type TodoList = { groups: Record<string, { _id: string }[]>; total: number };
type PhotoUpload = { storageId: string };

function fixture() {
  const sqlite = new Database(":memory:");
  for (const migration of migrations) sqlite.exec(migration);
  function prepare(sql: string, bindings: SQLQueryBindings[] = []) {
    const query = sqlite.query(sql);
    return {
      bind: (...bindings: SQLQueryBindings[]) => prepare(sql, bindings),
      async first(column?: string) {
        const record = query.get(...bindings) as Record<string, unknown> | null;
        return column && record ? record[column] : record;
      },
      async all() {
        return { results: query.all(...bindings) };
      },
      execute() {
        const results = query.all(...bindings);
        const meta = sqlite
          .query<{ changes: number }, []>("SELECT changes() AS changes")
          .get()!;
        return { results, meta };
      },
      async run() {
        return this.execute();
      },
    };
  }
  const DB = {
    prepare,
    async batch(statements: { execute(): unknown }[]) {
      return sqlite.transaction(() =>
        statements.map((statement) => statement.execute())
      )();
    },
  } as unknown as D1Database;
  const photos = new Map<
    string,
    { body: ArrayBuffer; size: number; httpMetadata: { contentType: string } }
  >();
  const PHOTOS = {
    async put(
      key: string,
      body: ArrayBuffer,
      { httpMetadata }: { httpMetadata: { contentType: string } }
    ) {
      photos.set(key, { body, size: body.byteLength, httpMetadata });
    },
    async delete(key: string) {
      photos.delete(key);
    },
    async head(key: string) {
      const photo = photos.get(key);
      return photo
        ? { size: photo.size, httpMetadata: photo.httpMetadata }
        : null;
    },
    async get(key: string) {
      const photo = photos.get(key);
      return photo && { ...photo, body: new Blob([photo.body]).stream() };
    },
  } as unknown as R2Bucket;

  const env = { DB, PHOTOS };
  const fetchCrew = (
    path: string,
    email: string | null,
    options?: RequestInit
  ) =>
    handleCrew(
      new Request(new URL(path, "https://crew.example"), options),
      env,
      email
    );

  function post(
    route: string,
    args: unknown = {},
    email: string | null = alice
  ) {
    return fetchCrew(`/api/data/${route}`, email, {
      method: "POST",
      body: JSON.stringify(args),
    });
  }

  async function request<T = unknown>(
    route: string,
    args: unknown = {},
    email: string | null = alice
  ) {
    const result = await post(route, args, email);
    expect(result.status).toBe(200);
    return (await result.json()) as T;
  }

  async function profiles() {
    const aliceId = await request<string>("users.upsert", {
      name: "Alice",
      email: bob,
    });
    const bobId = await request<string>("users.upsert", { name: "Bob" }, bob);
    return { aliceId, bobId };
  }

  return { DB, sqlite, fetchCrew, request, post, profiles, photos };
}

test("authenticated inventory writes and public projections use the correct identity and fields", async () => {
  const app = fixture();
  const { aliceId } = await app.profiles();
  const a = await app.request<string>("locations.create", { name: " A " });
  const b = await app.request<string>("locations.create", { name: "B" });
  await app.request("locationOrders.batchUpdateOrder", {
    locationIds: [b, a],
    userEmail: bob,
  });
  const item = await app.request<string>("inventory.create", {
    name: "Tools",
    locationId: b,
    userEmail: bob,
  });
  await app.request("inventory.updateQty", { id: item, qty: 8 });
  await app.request("inventory.updateRemarks", {
    id: item,
    remarks: "shelf 3",
  });

  const crew = await app.request<InventoryList>("inventory.list", {
    search: "Too",
    userEmail: bob,
  });
  expect(crew.groups.map((group) => group.location?._id)).toEqual([
    undefined,
    b,
    a,
  ]);
  expect(crew.groups[1].items[0]).toMatchObject({
    qty: 8,
    remarks: "shelf 3",
    updatedByUserId: aliceId,
    updatedByCurrentName: "Alice",
    isActive: true,
  });
  const publicInventory = {
    groups: [
      { location: null, order: null, items: [] },
      { location: { _id: a, name: "A" }, order: null, items: [] },
      {
        location: { _id: b, name: "B" },
        order: null,
        items: [{ _id: item, name: "Tools", locationId: b, remarks: "shelf 3" }],
      },
    ],
    totalCount: 1,
  };
  expect(
    await app.request<InventoryList>(
      "inventory.list",
      { userEmail: alice, guest: false },
      null
    )
  ).toEqual(publicInventory);
  expect(
    await app.request<InventoryList>("inventory.list", { guest: true })
  ).toEqual(publicInventory);
  expect(await app.request("locations.list", { guest: true })).toEqual([
    { _id: a, name: "A" },
    { _id: b, name: "B" },
  ]);
  expect(
    (await app.post("inventory.updateQty", { id: item, qty: -1 })).status
  ).toBe(400);
  expect((await app.post("inventory.getById", { id: item }, null)).status).toBe(
    401
  );

  await app.request("inventory.updateLocation", { id: item });
  expect(
    (await app.request<InventoryList>("inventory.list", { locationId: "none" }))
      .groups[0].items[0]
  ).not.toHaveProperty("locationId");
  expect(
    (await app.request<InventoryList>("inventory.list", { locationId: b }))
      .totalCount
  ).toBe(0);
  await app.request("inventory.remove", { id: item });
  await app.request("inventory.remove", { id: item });
  expect((await app.request<InventoryList>("inventory.list")).totalCount).toBe(
    0
  );
});

test("location order preferences are isolated and upserted by user and location", async () => {
  const app = fixture();
  await app.profiles();
  const a = await app.request<string>("locations.create", { name: "A" });
  const b = await app.request<string>("locations.create", { name: "B" });
  const id = await app.request<string>("locationOrders.upsert", {
    locationId: a,
    order: -2,
    userEmail: bob,
  });
  expect(
    await app.request<string>("locationOrders.upsert", {
      locationId: a,
      order: 1,
    })
  ).toBe(id);
  await app.request("locationOrders.batchUpdateOrder", {
    locationIds: [b, a, "missing"],
  });

  const orders = await app.request<LocationOrders>(
    "locationOrders.listWithOrders",
    { userEmail: bob }
  );
  expect(orders.map(({ order }) => order)).toEqual([1, 0]);
  expect(
    (
      await app.request<LocationOrders>(
        "locationOrders.listWithOrders",
        { userEmail: alice },
        bob
      )
    ).map(({ order }) => order)
  ).toEqual([null, null]);
  await app.request("locationOrders.remove", { locationId: b });
  expect(
    (await app.request<LocationOrders>("locationOrders.listWithOrders"))[1]
      .order
  ).toBeNull();
  await app.request("locations.remove", { id: a });
  expect(
    (await app.post("locationOrders.upsert", { locationId: a, order: 2 }))
      .status
  ).toBe(404);
});

test("notice ownership and allowlist checks cannot be spoofed via request arguments", async () => {
  const app = fixture();
  const { aliceId, bobId } = await app.profiles();
  app.sqlite
    .query("INSERT INTO crewEmails VALUES (?, ?, ?, ?, ?, ?)")
    .run("member", 1, alice, alice.toLowerCase(), 1, 1);
  expect(await isCrewEmailAllowed(app.DB, "  ALICE@EXAMPLE.COM  ")).toBe(true);
  expect(await app.request("crewEmails.isAllowed", { email: alice }, bob)).toBe(
    false
  );
  expect((await app.post("crewEmails.remove", { id: "member" })).status).toBe(
    404
  );
  expect(
    (
      await app.request<{ _id: string }>(
        "users.getCurrent",
        { userEmail: alice },
        bob
      )
    )._id
  ).toBe(bobId);

  const id = await app.request<string>("notices.create", {
    content: "  Crew bulletin  ",
    userEmail: bob,
  });
  await app.request("users.updateName", { name: " New name ", userEmail: bob });
  await app.request<string>("users.upsert", { name: "New Google name" });
  const [notice] = await app.request<object[]>(
    "notices.list",
    { search: "bulletin", userEmail: alice },
    bob
  );
  expect(notice).toMatchObject({
    content: "Crew bulletin",
    createdByUserId: aliceId,
    canEdit: false,
    createdByCurrentName: "New name",
  });
  expect(
    (
      await app.post(
        "notices.update",
        { id, content: "fake", userEmail: alice },
        bob
      )
    ).status
  ).toBe(403);
  expect(
    (await app.post("notices.remove", { id, userEmail: alice }, bob)).status
  ).toBe(403);
  expect(await app.request("notices.update", { id, content: "Updated" })).toBe(
    id
  );
  await app.request("notices.remove", { id });
  await app.request("notices.remove", { id });
  expect(await app.request("notices.getById", { id })).toBeNull();
});

test("todo lists preserve task sorting, filters, legacy statuses, and optional fields", async () => {
  const app = fixture();
  const { aliceId, bobId } = await app.profiles();
  const unassigned = await app.request<string>("todos.create", {
    name: "Third",
    priority: "LOW",
  });
  const mine = await app.request<string>("todos.create", {
    name: "First",
    assigneeId: aliceId,
    reminderDate: 1,
  });
  const urgent = await app.request<string>("todos.create", {
    name: "Second",
    assigneeId: bobId,
    priority: "URGENT",
  });
  const legacy = await app.request<string>("todos.create", {
    name: "Legacy",
    status: "IN_PROGRESS",
  });
  app.sqlite
    .query("UPDATE todos SET parentId = ? WHERE _id = ?")
    .run(mine, legacy);
  const list = await app.request<TodoList>("todos.list", { userEmail: bob });
  expect(list.groups.NOT_STARTED.map((todo) => todo._id)).toEqual([
    mine,
    urgent,
    unassigned,
  ]);
  expect(list.groups.DONE).toEqual([]);
  expect(list.total).toBe(3);

  await app.request(
    "todos.update",
    {
      id: mine,
      name: " Renamed ",
      reminderDate: null,
      assigneeId: "",
      priority: "",
      status: "DONE",
    },
    bob
  );
  const updated = await app.request<{ photoUrl: string | null } | null>(
    "todos.getById",
    { id: mine }
  );
  expect(updated).toMatchObject({
    name: "Renamed",
    status: "DONE",
    canEdit: true,
    canDelete: true,
    photoUrl: null,
  });
  for (const key of ["assigneeId", "assigneeName", "reminderDate", "priority"])
    expect(updated).not.toHaveProperty(key);
  expect(
    (
      await app.request<TodoList>("todos.list", {
        status: ["DONE"],
        search: "rename",
      })
    ).total
  ).toBe(1);
  expect(
    (await app.request<TodoList>("todos.list", { assigneeId: bobId })).total
  ).toBe(1);
  expect((await app.post("todos.create", { name: "  " })).status).toBe(400);
});

test("Todo reminders validate date and time together and sort by Hong Kong day and time", async () => {
  const app = fixture();
  await app.profiles();
  const midnight = Date.parse("2026-12-11T16:00:00Z");
  const create = (name: string, reminderDate: number, reminderTime?: string) =>
    app.request<string>("todos.create", {
      name,
      reminderDate,
      reminderTime,
      priority: "URGENT",
    });
  const later = await create("Later", midnight, "21:05");
  const legacy = await create("Legacy", midnight + 60_000);
  const earlier = await create("Earlier", midnight + 120_000, "06:59");
  const yesterday = await create("Yesterday", midnight - 1, "23:59");
  const get = (id: string) => app.request("todos.getById", { id });
  const update = (fields: object) =>
    app.post("todos.update", { id: later, ...fields });

  expect(await get(legacy)).toMatchObject({ reminderTime: "07:00" });
  expect(await get(later)).toMatchObject({
    reminderDate: midnight,
    reminderTime: "21:05",
  });
  const list = await app.request<TodoList>("todos.list");
  expect(list.groups.NOT_STARTED.map(({ _id }) => _id)).toEqual([
    yesterday,
    earlier,
    legacy,
    later,
  ]);

  for (const reminderTime of [700, null, "7:00", "24:00", "12:60", "12:00\n"]) {
    expect(
      (await update({ reminderDate: midnight, reminderTime })).status
    ).toBe(400);
  }
  expect(
    (await app.post("todos.create", { name: "No date", reminderTime: "00:00" }))
      .status
  ).toBe(400);
  expect((await update({ reminderTime: "00:00" })).status).toBe(400);
  expect(
    (await update({ reminderDate: null, reminderTime: "00:00" })).status
  ).toBe(400);
  expect((await update({ remarks: "Updated" })).status).toBe(200);
  expect(await get(later)).toMatchObject({ reminderTime: "21:05" });
  expect(
    (await update({ reminderDate: midnight, reminderTime: "00:00" })).status
  ).toBe(200);
  expect(await get(later)).toMatchObject({ reminderTime: "00:00" });
  expect((await update({ reminderDate: midnight })).status).toBe(200);
  expect(await get(later)).toMatchObject({ reminderTime: "07:00" });
  expect(
    (await update({ reminderDate: midnight, reminderTime: "23:59" })).status
  ).toBe(200);
  expect((await update({ reminderDate: null })).status).toBe(200);
  expect(await get(later)).not.toHaveProperty("reminderDate");
  expect(await get(later)).not.toHaveProperty("reminderTime");
  expect(
    app.sqlite.query("SELECT reminderTime FROM todos WHERE _id = ?").get(later)
  ).toEqual({ reminderTime: null });
});

test("photos require authenticated upload, ownership to attach, and an active reference to serve", async () => {
  const app = fixture();
  await app.profiles();
  const task = await app.request<string>("todos.create", { name: "Task" });
  const second = await app.request<string>("todos.create", { name: "Second" });
  const url = await app.request<string>("todos.generateUploadUrl");
  const upload = (
    url: string,
    email: string | null = alice,
    type = "image/jpeg"
  ) =>
    app.fetchCrew(url, email, {
      method: "POST",
      body: "photo bytes",
      headers: { "Content-Type": type },
    });

  expect((await upload(url, null)).status).toBe(401);
  expect((await upload(url, bob)).status).toBe(404);
  expect((await upload(url, alice, "image/svg+xml")).status).toBe(415);
  const { storageId } = (await (await upload(url)).json()) as PhotoUpload;
  expect(storageId).toBe(url.split("/").at(-1)!);
  expect((await upload(url)).status).toBe(404);
  expect((await app.fetchCrew(url, alice)).status).toBe(404);
  expect(
    (
      await app.post(
        "todos.setPhoto",
        { id: task, storageId, userEmail: alice },
        bob
      )
    ).status
  ).toBe(404);
  expect(await app.request("todos.setPhoto", { id: task, storageId })).toBe(
    task
  );
  expect(await app.request("todos.setPhoto", { id: task, storageId })).toBe(
    task
  );
  expect(
    (await app.post("todos.setPhoto", { id: second, storageId })).status
  ).toBe(404);
  expect(
    (
      await app.request<{ photoUrl: string | null } | null>("todos.getById", {
        id: task,
      })
    )?.photoUrl
  ).toBe(url);
  expect((await app.fetchCrew(url, null)).status).toBe(401);
  const photo = await app.fetchCrew(url, bob);
  expect(photo.headers.get("Content-Type")).toBe("image/jpeg");
  expect(await photo.text()).toBe("photo bytes");

  const newUrl = await app.request<string>("todos.generateUploadUrl", {}, bob);
  const uploadAgain = await upload(newUrl, bob);
  const newPhoto = ((await uploadAgain.json()) as PhotoUpload).storageId;
  await app.request("todos.setPhoto", { id: task, storageId: newPhoto }, bob);
  expect(app.photos.has(storageId)).toBe(false);
  await app.request("todos.removePhoto", { id: task });
  expect(app.photos.has(newPhoto)).toBe(false);
  expect(
    (
      await app.request<{ photoUrl: string | null } | null>("todos.getById", {
        id: task,
      })
    )?.photoUrl
  ).toBeNull();

  app.photos.set("imported", {
    body: new ArrayBuffer(0),
    size: 0,
    httpMetadata: { contentType: "image/png" },
  });
  app.sqlite
    .query("UPDATE todos SET photoId = 'imported' WHERE _id = ?")
    .run(task);
  expect((await app.fetchCrew("/api/photos/imported", bob)).status).toBe(200);
  await app.request("todos.remove", { id: task });
  expect(app.photos.has("imported")).toBe(false);
  expect(
    await app.request<{ photoUrl: string | null } | null>("todos.getById", {
      id: task,
    })
  ).toBeNull();
});

test("daily verses refresh through crew only and read from D1 as a guest", async () => {
  const app = fixture();
  expect(await app.request("dailyVerse.get", {}, null)).toBeNull();
  expect((await app.post("dailyVerse.refreshVerse", {}, null)).status).toBe(
    401
  );
  expect((await app.fetchCrew("/api/data/dailyVerse.get", null)).status).toBe(
    405
  );
  expect((await app.post("constructor.constructor")).status).toBe(404);
  expect((await app.post("users.toString")).status).toBe(404);
  expect((await app.post("locations.list", null)).status).toBe(400);

  const fetch = globalThis.fetch;
  globalThis.fetch = mock(async (input: string) =>
    input.includes("ourmanna")
      ? Response.json({
          verse: { details: { reference: "John 3:16", text: "English verse" } },
        })
      : Response.json({
          chapter: {
            content: [
              {
                type: "verse",
                number: 16,
                content: ["中文", { text: "經文" }],
              },
            ],
          },
        })
  ) as unknown as typeof fetch;
  try {
    expect(await app.request("dailyVerse.refreshVerse")).toEqual({
      success: true,
      fallback: false,
    });
    expect(await app.request("dailyVerse.get", {}, null)).toMatchObject({
      date: new Date().toISOString().slice(0, 10),
      text: "中文經文",
      reference: "約翰福音 3:16",
    });
  } finally {
    globalThis.fetch = fetch;
  }
});
