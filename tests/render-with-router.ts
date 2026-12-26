import { createElement } from "react";
import { renderToStaticMarkup as render } from "react-dom/server";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";

const router = createRouter({
  routeTree: createRootRoute(),
  history: createMemoryHistory(),
});
export function renderToStaticMarkup(element: React.ReactNode) {
  return render(
    createElement(RouterContextProvider, { router, children: element })
  );
}
