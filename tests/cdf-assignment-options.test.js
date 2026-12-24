import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AccountAccessRow } from "../components/settings/CdfTeacherAssignments";

test("inactive teachers never appear as choices, even for an existing link", () => {
  const teachers = [
    { id: "T1", name: "Current Teacher", active: true },
    { id: "T2", name: "Former Teacher", active: false },
  ];
  for (const teacherId of [null, "T1", "T2"]) {
    const html = renderToStaticMarkup(
      createElement(AccountAccessRow, {
        account: { name: "Account", email: "account@example.org", teacherId },
        teachers,
        busy: false,
        onSave() {},
      })
    );
    const select = html.match(/<select.*?<\/select>/s)[0];
    expect(select).toContain("Current Teacher");
    expect(select).not.toContain("Former Teacher");
    expect(select).not.toContain("teacher:T2");
    expect(html.includes("Former Teacher")).toBe(teacherId === "T2");
    expect(html).toMatch(/<button[^>]*disabled/);
    expect(html).not.toContain("找不到教師");
  }
});
