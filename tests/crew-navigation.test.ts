import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AppShell } from "../components/AppShell";
import { RouteLoading } from "../components/Loading";
import { Nav } from "../components/Nav";
import { CdfWorkspace } from "../components/cdf/workspace";
import { ToastProvider } from "../components/ui/Toast";
import { dailyVerseDate, timeUntilNextDailyVerse } from "../lib/dailyVerseDate";
import { SessionContext } from "../lib/session";
import { Route as InventoryRoute } from "../src/routes/_crew.inventory";
import { Route as NoticeRoute } from "../src/routes/_crew.notice";
import { Route as TodoRoute } from "../src/routes/_crew.todo";
import { Route as ProfileRoute } from "../src/routes/_crew.settings.profile";
import { Route as LocationsRoute } from "../src/routes/_crew.settings.locations";
import { Route as LocationOrderRoute } from "../src/routes/_crew.settings.location-order";
import { Route as GuestInventoryRoute } from "../src/routes/guest.inventory";

const destinations = [
  ["/inventory", "庫存"],
  ["/notice", "告示"],
  ["/todo", "待辦事項"],
  ["/cdf", "CDF"],
  ["/settings/profile", "設定"],
] as const;

const pageCases = [
  ["/inventory", "庫存", InventoryRoute],
  ["/notice", "告示", NoticeRoute],
  ["/todo", "待辦事項", TodoRoute],
  ["/cdf/attendance", "CDF", null],
  ["/settings/profile", "設定", ProfileRoute],
  ["/settings/locations", "位置設定", LocationsRoute],
  ["/settings/location-order", "位置排序", LocationOrderRoute],
] as const;

const verse = { text: "Daily verse text", reference: "Verse reference" };

async function renderNavigation(
  pathname: string,
  pendingTo?: string,
  children: ReactNode = createElement(Nav),
  seed?: (client: QueryClient) => void
) {
  const rootRoute = createRootRoute();
  const routeTree = rootRoute.addChildren(
    [
      ...destinations.map(([path]) => path),
      "/cdf/attendance",
      "/cdf/schedule",
      "/settings/locations",
      "/settings/location-order",
      "/cdf-other",
      "/guest/inventory",
    ].map((path) => createRoute({ getParentRoute: () => rootRoute, path }))
  );
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [pathname] }),
  });
  await router.load();
  if (pendingTo) {
    router.stores.location.set(router.buildLocation({ to: pendingTo }));
    router.stores.status.set("pending");
  }

  const client = new QueryClient();
  const date = dailyVerseDate();
  client.setQueryData(["dailyVerse", date], { ...verse, date });
  seed?.(client);
  return renderToStaticMarkup(
    createElement(RouterContextProvider, {
      router,
      children: createElement(QueryClientProvider, {
        client,
        children: createElement(SessionContext.Provider, {
          value: {
            user: { email: "test@example.com", name: "Test" },
            isCdfOwner: false,
            expiresAt: Date.now() + 60000,
          },
          children: createElement(ToastProvider, { children }),
        }),
      }),
    })
  );
}

test("the header keeps the logo and sign-out follows the settings sections", async () => {
  const Settings = ProfileRoute.options.component;
  assert.ok(Settings);
  const html = await renderNavigation(
    "/settings/profile",
    undefined,
    createElement(AppShell, { children: createElement(Settings) }),
    (client) => client.setQueryData(["crew", "users.getCurrent", {}], {
      name: "Test",
      email: "test@example.com",
    })
  );
  const header = html.match(/<header\b.*?<\/header>/)?.[0] ?? "";
  assert.match(header, /href="\/todo".*<img\b/);
  assert.doesNotMatch(header, /<button\b|\/settings\/profile/);
  assert.match(html, /<h1[^>]*>設定<\/h1>/);
  assert.equal(html.match(/登出<\/button>/g)?.length, 1);
  assert.match(html, /<h2[^>]*>推播提醒<\/h2>.*<\/section><button\b[^>]*>.*登出<\/button>/);
  assert.doesNotMatch(html, /登出後需重新開啟提醒/);
});

function assertPageLoading(html: string, title: string) {
  assert.equal(html.match(/<h1\b/g)?.length, 1);
  assert.equal(html.match(/<blockquote\b/g)?.length, 1);
  assert.equal(html.match(/animate-spin/g)?.length, 1);
  assert.match(
    html,
    new RegExp(`<main\\b.*<h1[^>]*>${title}</h1>.*Daily verse text.*role="status" class="crew-page-loading".*animate-spin.*載入中.*</main>`, "s")
  );
}

test("switching CDF tabs keeps both navigation bars and one loading indicator", async () => {
  const html = await renderNavigation(
    "/cdf/attendance",
    "/cdf/schedule",
    createElement(AppShell, {
      children: createElement(CdfWorkspace, { children: null }),
    })
  );
  assertPageLoading(html, "CDF");
  const bars = html.match(/<nav\b.*?<\/nav>/g) ?? [];
  assert.equal(bars.length, 2);
  for (const bar of bars) {
    assert.equal(bar.match(/<svg\b/g)?.length, 5);
    assert.doesNotMatch(bar, /animate-spin/);
  }
});

test("pending crew destinations use a single indicator below the title and verse", async () => {
  const shell = createElement(AppShell, { children: "Page content" });
  for (const [to, title] of [...pageCases, ["/cdf", "CDF"]] as const) {
    const html = await renderNavigation(
      to === "/todo" ? "/cdf/attendance" : "/todo",
      to,
      shell
    );
    assertPageLoading(html, title);
    assert.doesNotMatch(html, /Page content/);
    const nav = html.match(/<nav\b.*?<\/nav>/)?.[0] ?? "";
    assert.equal(nav.match(/<svg\b/g)?.length, 5);
    assert.doesNotMatch(nav, /animate-spin/);
  }
});

test("initial crew page data uses the same indicator and shared heading", async () => {
  for (const [path, title, route] of pageCases) {
    const page = route?.options.component
      ? createElement(route.options.component)
      : createElement(CdfWorkspace, { children: null });
    const html = await renderNavigation(path, undefined, createElement(AppShell, {
      children: page,
    }));
    assertPageLoading(html, title);
    assert.doesNotMatch(html, /<main\b.*<(nav|h2)\b.*crew-page-loading/s);
    assert.ok(html.includes(path.startsWith("/cdf") ? "max-w-[105rem]" : "max-w-7xl"));
  }
});

test("a router fallback inside the crew outlet uses the same page indicator", async () => {
  const html = await renderNavigation("/inventory", undefined, createElement(AppShell, {
    children: createElement(RouteLoading),
  }));
  assertPageLoading(html, "庫存");
});

test("same-page search updates and already available initial data skip the indicator", async () => {
  const searchHtml = await renderNavigation(
    "/cdf/attendance",
    "/cdf/attendance?date=2030-01-14",
    createElement(AppShell, { children: "Page content" })
  );
  assert.match(searchHtml, /Page content/);
  assert.doesNotMatch(searchHtml, /animate-spin/);

  const html = await renderNavigation(
    "/inventory",
    undefined,
    createElement(AppShell, { children: createElement(InventoryRoute.options.component!) }),
    (client) => {
      client.setQueryData(["crew", "locations.list", {}], []);
      client.setQueryData(
        ["crew", "inventory.list", { locationId: "all" }],
        { groups: [], totalCount: 0 }
      );
    }
  );
  assert.match(html, /<h1[^>]*>庫存<\/h1>.*Daily verse text/);
  assert.doesNotMatch(html, /animate-spin/);
});

test("guest inventory retains its guest verse and loading message", async () => {
  const html = await renderNavigation(
    "/guest/inventory",
    undefined,
    createElement(GuestInventoryRoute.options.component!),
    (client) => client.setQueryData(
      ["crew", "dailyVerse.get", {}],
      { text: "Guest verse text", reference: "Guest reference", date: dailyVerseDate() }
    )
  );
  assert.match(html, /<h1[^>]*>庫存<\/h1>.*Guest verse text.*載入庫存/);
  assert.doesNotMatch(html, /Daily verse text|crew-page-loading/);
});

test("the verse refresh date changes at the same UTC midnight as the server", () => {
  const beforeMidnight = new Date("2030-12-31T23:59:59.950Z");
  assert.equal(dailyVerseDate(beforeMidnight), "2030-12-31");
  assert.equal(timeUntilNextDailyVerse(beforeMidnight), 50);
  const afterMidnight = new Date(beforeMidnight.getTime() + 50);
  assert.equal(dailyVerseDate(afterMidnight), "2031-01-01");
  assert.equal(timeUntilNextDailyVerse(afterMidnight), 86400000);
});

test("crew navigation renders one list of five labeled destinations in order", async () => {
  const html = await renderNavigation("/todo");
  assert.equal(html.match(/<nav\b/g)?.length, 1);
  const links = Array.from(
    html.matchAll(
      /<a\b[^>]*href="([^"]+)"[^>]*>.*?<span\b[^>]*>(.*?)<\/span><\/a>/g
    )
  );
  assert.deepEqual(
    links.map((link) => link.slice(1)),
    destinations
  );
  assert.equal(html.match(/<svg\b[^>]*aria-hidden="true"/g)?.length, 5);
});

test("the selected link and mobile highlight follow section routes", async () => {
  const cases = [
    ["/inventory", "/inventory", 0],
    ["/notice", "/notice", 100],
    ["/todo", "/todo", 200],
    ["/cdf", "/cdf", 300],
    ["/cdf/attendance?date=2030-01-14", "/cdf", 300],
    ["/settings/profile", "/settings/profile", 400],
    ["/settings/locations", "/settings/profile", 400],
    ["/settings/location-order", "/settings/profile", 400],
  ] as const;

  for (const [location, href, offset] of cases) {
    const html = await renderNavigation(location);
    const currentLinks = Array.from(
      html.matchAll(/<a\b(?=[^>]*aria-current="page")[^>]*href="([^"]+)"/g)
    );
    assert.deepEqual(
      currentLinks.map((link) => link[1]),
      [href],
      location
    );
    assert.ok(
      html.includes(`transform:translateX(var(--swipe-highlight, ${offset}%))`),
      location
    );
  }
});

test("a neighboring path does not select a navigation destination", async () => {
  const html = await renderNavigation("/cdf-other");
  assert.doesNotMatch(html, /aria-current|transform:translateX/);
});
