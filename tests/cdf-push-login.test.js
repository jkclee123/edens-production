import { expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

mock.module("@/auth", () => ({ auth: (handler) => handler }));
const { default: middleware } = await import("../middleware");

test("login preserves the notification date without forwarding unrelated parameters", () => {
  const origin = "https://example.org";
  for (const [path, expected] of [
    [
      "/cdf/attendance?date=2026-12-24&other=1",
      "/cdf/attendance?date=2026-12-24",
    ],
    ["/cdf/attendance?date=invalid", "/cdf/attendance"],
    ["/todo?date=2026-12-24", "/todo"],
  ]) {
    const response = middleware(new NextRequest(origin + path));
    const target = new URL(response.headers.get("location"));
    expect(target.origin).toBe(origin);
    expect(target.pathname).toBe("/login");
    expect(target.searchParams.get("callbackUrl")).toBe(expected);
  }
});
