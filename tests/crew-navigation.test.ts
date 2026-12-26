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
import { Nav } from "../components/Nav";
import { CdfWorkspace } from "../components/cdf/workspace";
import { SessionContext } from "../lib/session";
import { Route as SettingsRoute } from "../src/routes/_crew.settings.profile";

const destinations = [
  ["/inventory", "庫存"],
  ["/notice", "告示"],
  ["/todo", "待辦事項"],
  ["/cdf", "CDF"],
  ["/settings/profile", "設定"],
] as const;

async function renderNavigation(
  pathname: string,
  pendingTo?: string,
  children: ReactNode = createElement(Nav)
) {
  const rootRoute = createRootRoute();
  const routeTree = rootRoute.addChildren(
    [
      ...destinations.map(([path]) => path),
      "/cdf/attendance",
      "/settings/locations",
      "/settings/location-order",
      "/cdf-other",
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

  return renderToStaticMarkup(
    createElement(RouterContextProvider, {
      router,
      children: createElement(QueryClientProvider, {
        client: new QueryClient(),
        children: createElement(SessionContext.Provider, {
          value: {
            user: { email: "test@example.com", name: "Test" },
            isCdfOwner: false,
            expiresAt: Date.now() + 60000,
          },
          children,
        }),
      }),
    })
  );
}

test("the header keeps the logo and sign-out is available in settings", async () => {
  const Settings = SettingsRoute.options.component;
  assert.ok(Settings);
  const html = await renderNavigation(
    "/settings/profile",
    undefined,
    createElement(AppShell, { children: createElement(Settings) })
  );
  const header = html.match(/<header\b.*?<\/header>/)?.[0] ?? "";
  assert.match(header, /href="\/todo".*<img\b/);
  assert.doesNotMatch(header, /<button\b|\/settings\/profile/);
  assert.match(html, /<h1[^>]*>設定<\/h1>/);
  assert.match(html, /<button\b[^>]*>.*登出<\/button>/);
});

test("CDF tabs keep their icons while the page loads", async () => {
  const html = await renderNavigation(
    "/cdf/attendance",
    "/cdf/schedule",
    createElement(CdfWorkspace, { children: null })
  );
  const tabs = html.match(/<nav\b.*?<\/nav>/)?.[0] ?? "";
  assert.equal(tabs.match(/<svg\b/g)?.length, 5);
  assert.doesNotMatch(tabs, /animate-spin/);
  assert.match(html, /animate-spin.*載入課務紀錄/);
});

test("entering CDF shows a spinner in the page and keeps navigation icons static", async () => {
  const shell = createElement(AppShell, { children: "Page content" });
  for (const to of ["/cdf", "/cdf/attendance"]) {
    const html = await renderNavigation("/todo", to, shell);
    assert.equal(html.match(/animate-spin/g)?.length, 1);
    assert.match(html, /<main\b[^>]*>.*animate-spin.*載入課務紀錄.*<\/main>/);
    assert.doesNotMatch(html, /Page content/);
    assert.match(html, /href="\/cdf"[^>]*><svg\b/);
  }

  for (const [from, to] of [
    ["/cdf/attendance", "/cdf/schedule"],
    ["/cdf/attendance", "/todo"],
    ["/todo", "/cdf-other"],
    ["/cdf/attendance"],
  ]) {
    const html = await renderNavigation(from, to, shell);
    assert.doesNotMatch(html, /animate-spin/);
    assert.match(html, /Page content/);
  }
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
