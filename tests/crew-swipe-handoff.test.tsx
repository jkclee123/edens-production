import { expect, mock, test } from "bun:test";
import {
  Window,
  type HTMLElement as DomHTMLElement,
  type HTMLAnchorElement as DomAnchor,
} from "happy-dom";

// Bun normally selects the router's server entry point.
mock.module("@tanstack/router-core/isServer", () => ({ isServer: undefined }));

const { act } = await import("react");
const { createRoot } = await import("react-dom/client");
const {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  RouterProvider,
} = await import("@tanstack/react-router");
const { QueryClient, QueryClientProvider } =
  await import("@tanstack/react-query");
const { AppShell } = await import("../components/AppShell");
const { ToastProvider } = await import("../components/ui/Toast");
const { SessionContext } = await import("../lib/session");
const { Route: Inventory } = await import("../src/routes/_crew.inventory");
const { Route: Notice } = await import("../src/routes/_crew.notice");
const { Route: Todo } = await import("../src/routes/_crew.todo");
const { Route: Attendance } =
  await import("../src/routes/_crew.cdf.attendance");
const { Route: Schedule } = await import("../src/routes/_crew.cdf.schedule");
const { Route: Profile } = await import("../src/routes/_crew.settings.profile");

const responses: Record<string, unknown> = {
  "/api/cdf": {
    revision: 1,
    canEdit: true,
    data: {
      students: [],
      teachers: [],
      timetable: [],
      lessons: [],
      historical_hours: [],
      historical_attendance: [],
    },
  },
  "/api/cdf?operation=assignments": { revision: 1, users: [], teachers: [] },
  "/api/push": { publicKey: null, todo: false, cdf: false },
  "/api/data/locations.list": [],
  "/api/data/inventory.list": { groups: [], totalCount: 0 },
  "/api/data/notices.list": [],
  "/api/data/todos.list": { total: 0, groups: {} },
  "/api/data/users.list": [],
  "/api/data/users.getCurrent": { name: "Owner", email: "owner@example.com" },
  "/api/data/dailyVerse.get": { text: "Verse", reference: "", date: "" },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

async function waitFor(check: () => unknown) {
  for (let count = 0; count < 50; count++) {
    if (check()) return;
    await act(async () => {
      await Bun.sleep(10);
    });
  }
  expect(check()).toBeTruthy();
}

async function mount(initialPath: string, delayed: string[]) {
  const win = new Window({ url: "https://crew.test" });
  const {
    document,
    navigator,
    location,
    localStorage,
    Element,
    HTMLElement,
    Event,
  } = win;
  win.happyDOM.setViewport({ width: 400, height: 800 });
  Object.defineProperty(document.documentElement, "clientWidth", {
    value: 400,
  });
  localStorage.setItem(
    "edens-todo-preferences",
    JSON.stringify({
      filters: { search: "rehearsal" },
    })
  );
  const registration = {
    pushManager: { getSubscription: async () => null, subscribe() {} },
  };
  Object.defineProperty(navigator, "serviceWorker", {
    value: { ready: Promise.resolve(registration) },
  });
  Object.defineProperty(win, "PushManager", {
    value: function PushManager() {},
  });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  function install(globals: Record<string, unknown>) {
    for (const [name, value] of Object.entries(globals)) {
      originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, {
        value,
        configurable: true,
        writable: true,
      });
    }
  }

  const requests: {
    path: string;
    signal?: AbortSignal | null;
    body?: BodyInit | null;
  }[] = [];
  const reads = new Map(delayed.map((path) => [path, deferred<Response>()]));
  install({
    window: win,
    document,
    navigator,
    location,
    localStorage,
    Element,
    HTMLElement,
    Event,
    Notification: class {
      static permission = "default";
    },
    scrollTo: win.scrollTo.bind(win),
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: (path: string, init?: RequestInit) => {
      requests.push({ path, signal: init?.signal, body: init?.body });
      const read = reads.get(path);
      if (read) return read.promise;
      if (path in responses)
        return Promise.resolve(Response.json(responses[path]));
      if (path.startsWith("/api/cdf?revision="))
        return Promise.resolve(new Response(null, { status: 204 }));
      throw new Error("Unexpected fetch " + path);
    },
  });

  const rootRoute = createRootRoute();
  let authGate: ReturnType<typeof deferred<void>> | undefined;
  const crew = createRoute({
    getParentRoute: () => rootRoute,
    id: "_crew",
    beforeLoad: () => authGate?.promise,
    component: () => (
      <AppShell>
        <Outlet />
      </AppShell>
    ),
  });
  const cdf = createRoute({ getParentRoute: () => crew, path: "cdf" });
  const routeTree = rootRoute.addChildren([
    crew.addChildren([
      ...(
        [
          ["inventory", Inventory],
          ["notice", Notice],
          ["todo", Todo],
          ["settings/profile", Profile],
        ] as const
      ).map(([path, route]) =>
        createRoute({
          getParentRoute: () => crew,
          path,
          component: route.options.component,
        })
      ),
      cdf.addChildren([
        createRoute({
          getParentRoute: () => cdf,
          path: "/",
          beforeLoad: () => {
            throw redirect({ to: "/cdf/attendance" });
          },
        }),
        createRoute({
          getParentRoute: () => cdf,
          path: "attendance",
          component: Attendance.options.component,
        }),
        createRoute({
          getParentRoute: () => cdf,
          path: "schedule",
          component: Schedule.options.component,
        }),
      ]),
    ]),
  ]);
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
    isServer: false,
  });
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 5000, gcTime: Infinity },
    },
  });
  const root = createRoot(document.body as unknown as HTMLElement);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <SessionContext.Provider
            value={{
              user: { name: "Owner", email: "owner@example.com" },
              isCdfOwner: true,
              expiresAt: Date.now() + 60000,
            }}
          >
            <RouterProvider router={router} />
          </SessionContext.Provider>
        </ToastProvider>
      </QueryClientProvider>
    );
  });
  await waitFor(() => document.querySelector(".crew-page-body"));
  const pane = () => document.querySelector(".crew-page-body > [inert]");
  const at = (x: number) =>
    new win.Touch({
      identifier: 1,
      clientX: x,
      clientY: 80,
      target: document.querySelector("main")!,
    });
  function touch(type: string, x: number) {
    const ending = type === "touchend" || type === "touchcancel";
    document.querySelector("main")!.dispatchEvent(
      new win.TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: ending ? [] : [at(x)],
        changedTouches: [at(x)],
      })
    );
  }

  return {
    router,
    window: win,
    document,
    requests,
    pane,
    async drag(side: number) {
      await act(async () => {
        touch("touchstart", side > 0 ? 280 : 120);
        touch("touchmove", side > 0 ? 60 : 340);
      });
      await waitFor(pane);
    },
    async release(side: number) {
      await act(async () => touch("touchend", side > 0 ? 70 : 330));
    },
    async reverse() {
      await act(async () => touch("touchmove", 365));
    },
    async cancel() {
      await act(async () => touch("touchcancel", 200));
    },
    holdNavigation() {
      authGate = deferred<void>();
    },
    async continueNavigation() {
      await act(async () => {
        authGate?.resolve();
        authGate = undefined;
      });
    },
    async respond(path: string, response = Response.json(responses[path])) {
      await act(async () => {
        reads.get(path)?.resolve(response);
        reads.delete(path);
      });
    },
    async close() {
      await this.continueNavigation();
      await act(async () => root.unmount());
      client.clear();
      await win.close();
      for (const [name, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
}

const destinations = [
  {
    from: "/notice",
    to: "/inventory",
    side: -1,
    read: "/api/data/inventory.list",
    loaded: 'input[placeholder="搜尋..."]',
  },
  {
    from: "/inventory",
    to: "/notice",
    side: 1,
    read: "/api/data/notices.list",
    loaded: ".card",
  },
  {
    from: "/notice",
    to: "/todo",
    side: 1,
    read: "/api/data/todos.list",
    loaded: 'input[value="rehearsal"]',
  },
  {
    from: "/todo",
    to: "/cdf/attendance",
    side: 1,
    read: "/api/cdf",
    loaded: '[aria-label="出席紀錄"]',
  },
  {
    from: "/cdf/attendance",
    to: "/settings/profile",
    side: 1,
    read: "/api/push",
    loaded: '[role="switch"]',
  },
];

for (const { from, to, side, read, loaded } of destinations) {
  test(`swiping to ${to} promotes the loaded preview without refetching`, async () => {
    const assignments = to === "/settings/profile";
    const app = await mount(
      from,
      assignments ? [read, "/api/cdf?operation=assignments"] : [read]
    );
    try {
      await app.drag(side);
      expect(app.router.history.location.pathname).toBe(from);
      await waitFor(() => app.requests.some(({ path }) => path === read));
      await app.respond(read);
      await waitFor(() => app.pane()?.querySelector(loaded));
      const pane = app.pane()!;
      const node = pane.querySelector(loaded);
      if (to === "/todo") {
        const calls = app.requests.filter(({ path }) => path === read);
        expect(calls.map(({ body }) => JSON.parse(String(body)))).toEqual([
          { search: "rehearsal" },
        ]);
      }

      app.holdNavigation();
      await app.release(side);
      await waitFor(() => app.router.history.location.pathname !== from);
      expect(app.router.state.resolvedLocation?.pathname).toBe(from);
      expect(app.pane()).toBe(pane);
      expect(pane.querySelector(loaded)).toBe(node);
      await app.continueNavigation();
      await waitFor(
        () => app.router.state.resolvedLocation?.pathname === to && !app.pane()
      );
      expect(app.document.querySelector(".crew-page-body > div")).toBe(pane);
      expect(app.router.history.length).toBe(2);
      expect(pane.querySelector(loaded)).toBe(node);
      expect(pane.querySelector(".crew-page-loading")).toBeNull();
      expect(
        app.document.querySelector<DomHTMLElement>(".crew-page-body")?.style
          .transform
      ).toBe("");
      expect(app.requests.filter(({ path }) => path === read)).toHaveLength(1);

      if (assignments) {
        const path = "/api/cdf?operation=assignments";
        expect(
          app.requests.filter((request) => request.path === path)
        ).toHaveLength(1);
        expect(
          app.requests.find((request) => request.path === path)?.signal?.aborted
        ).toBe(false);
        await app.respond(path);
        expect(pane.textContent).not.toContain("正在載入 CDF 存取權限");
      }
    } finally {
      await app.close();
    }
  });
}

test("an in-flight CDF read survives the redirect and remains subscribed to access changes", async () => {
  const path = "/api/cdf";
  const revisionRead = "/api/cdf?revision=1&canEdit=true&delta=1";
  const app = await mount("/todo", [path, revisionRead]);
  try {
    await app.drag(1);
    await waitFor(() => app.requests.some((request) => request.path === path));
    const pane = app.pane();
    await app.release(1);
    await waitFor(
      () =>
        app.router.state.resolvedLocation?.pathname === "/cdf/attendance" &&
        !app.pane()
    );
    expect(
      app.requests.filter((request) => request.path === path)
    ).toHaveLength(1);
    expect(
      app.requests.find((request) => request.path === path)?.signal?.aborted
    ).toBe(false);
    expect(app.document.querySelector(".crew-page-body > div")).toBe(pane);
    expect(pane?.querySelector(".crew-page-loading")).toBeTruthy();

    await app.respond(path);
    await waitFor(() => pane?.querySelector('[aria-label="出席紀錄"]'));
    await act(async () =>
      app.window.dispatchEvent(new app.window.Event("cdf-change"))
    );
    expect(app.requests.some((request) => request.path === revisionRead)).toBe(
      true
    );
    const schedule = pane?.querySelector<DomAnchor>('a[href="/cdf/schedule"]');
    expect(schedule).toBeTruthy();
    await act(async () => schedule?.click());
    await waitFor(
      () => app.router.state.resolvedLocation?.pathname === "/cdf/schedule"
    );
    expect(app.document.querySelector(".crew-page-body > div")).toBe(pane);
    expect(
      app.requests.filter((request) => request.path === path)
    ).toHaveLength(1);
    await app.respond(revisionRead, new Response(null, { status: 403 }));
    expect(pane?.querySelector('[role="alert"]')).toBeTruthy();
  } finally {
    await app.close();
  }
});

test("reversing and canceling a swipe discards the CDF preview and leaves history at Todo", async () => {
  const path = "/api/cdf";
  const app = await mount("/todo", [path]);
  try {
    await app.drag(1);
    await waitFor(() => app.requests.some((request) => request.path === path));
    const read = app.requests.find((request) => request.path === path);
    const preview = app.pane();
    await app.reverse();
    await waitFor(() => app.pane() && app.pane() !== preview);
    expect(read?.signal?.aborted).toBe(true);
    await app.cancel();
    await waitFor(() => !app.pane());
    expect(app.router.history.location.pathname).toBe("/todo");
    expect(app.router.history.length).toBe(1);

    await app.drag(1);
    await waitFor(
      () => app.requests.filter((request) => request.path === path).length === 2
    );
    await app.respond(path, new Response(null, { status: 403 }));
    await waitFor(() => app.pane()?.querySelector('[role="alert"]'));
    const error = app.pane()?.querySelector('[role="alert"]') ?? null;
    await app.release(1);
    await waitFor(
      () =>
        app.router.state.resolvedLocation?.pathname === "/cdf/attendance" &&
        !app.pane()
    );
    expect(app.document.querySelector('main [role="alert"]')).toBe(error);
    expect(
      app.requests.filter((request) => request.path === path)
    ).toHaveLength(2);
  } finally {
    await app.close();
  }
});
