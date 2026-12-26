import { expect, test } from "bun:test";
import { callbackPath } from "../lib/navigation";

test("login preserves the notification date without forwarding unrelated parameters", () => {
  for (const [path, expected] of [
    [
      "/cdf/attendance?date=2026-12-24&other=1",
      "/cdf/attendance?date=2026-12-24",
    ],
    ["/cdf/attendance?date=invalid", "/cdf/attendance"],
    ["/cdf/attendance?date=2026-12-24&date=2026-12-25", "/cdf/attendance"],
    ["/todo?date=2026-12-24", "/todo"],
    ["//external.test/cdf/attendance", "/todo"],
    ["https://external.test/notice", "/todo"],
    ["/cdf/students/S001", "/cdf/students/S001"],
  ])
    expect(callbackPath(path)).toBe(expected);
});
