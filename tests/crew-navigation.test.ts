import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { Nav } from "../components/Nav";

const destinations = [
  ["/inventory", "庫存"],
  ["/notice", "告示"],
  ["/todo", "待辦事項"],
  ["/cdf", "CDF"],
  ["/settings/profile", "設定"],
] as const;

async function renderNavigation(pathname: string) {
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

  return renderToStaticMarkup(
    createElement(RouterContextProvider, {
      router,
      children: createElement(Nav),
    })
  );
}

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
