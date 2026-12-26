import assert from "node:assert/strict";
import { test } from "node:test";
import { navItems } from "../components/Nav";
import {
  movePageSwipe,
  pageSwipeDirection,
  pageSwipeIndex,
  pageSwipeOffset,
  startPageSwipe,
} from "../components/pageSwipe";

function point(clientX: number, clientY = 50, identifier = 1) {
  return { clientX, clientY, identifier };
}

function start(x = 200) {
  const gesture = startPageSwipe(point(x), 0, 400);
  assert.ok(gesture);
  return gesture;
}

test("swipe order follows the crew nav, including CDF and Settings subpages", () => {
  assert.deepEqual(
    navItems.map(({ to }, index) => pageSwipeIndex(to, navItems) === index),
    [true, true, true, true, true]
  );
  const cdf = pageSwipeIndex("/cdf/attendance", navItems);
  assert.equal(navItems[cdf - 1].to, "/todo");
  assert.equal(navItems[cdf + 1].to, "/settings/profile");
  assert.equal(pageSwipeIndex("/cdf/teachers/", navItems), cdf);
  assert.equal(pageSwipeIndex("/cdf/students", navItems), cdf);
  assert.equal(pageSwipeIndex("/settings/location-order", navItems), cdf + 1);
});

test("person detail and non-crew routes disable page swipes", () => {
  for (const pathname of [
    "/cdf/teachers/teacher-1",
    "/cdf/students/student-1/",
    "/cdf-other",
    "/guest/inventory",
    "/login",
  ]) {
    assert.equal(pageSwipeIndex(pathname, navItems), -1, pathname);
  }
});

test("the viewport edges, vertical movement, and different fingers are left to the browser", () => {
  assert.equal(startPageSwipe(point(24), 0, 400), null);
  assert.equal(startPageSwipe(point(376), 0, 400), null);
  assert.ok(startPageSwipe(point(25), 0, 400));
  const gesture = start();
  assert.deepEqual(movePageSwipe(gesture, point(195, 52)), {
    status: "pending",
  });
  assert.deepEqual(movePageSwipe(gesture, point(190, 60)), {
    status: "cancel",
  });
  assert.deepEqual(movePageSwipe(gesture, point(100, 50, 2)), {
    status: "cancel",
  });
  assert.equal(pageSwipeDirection(gesture, point(100), 100), 0);
});

test("a horizontal drag stays locked and commits after moving half the viewport", () => {
  const gesture = start(300);
  assert.deepEqual(movePageSwipe(gesture, point(280)), {
    status: "drag",
    dx: -20,
  });
  assert.deepEqual(movePageSwipe(gesture, point(100, 310)), {
    status: "drag",
    dx: -200,
  });
  assert.equal(pageSwipeDirection(gesture, point(101, 310), 400), 0);
  assert.equal(pageSwipeDirection(gesture, point(100, 310), 400), 1);
  assert.equal(pageSwipeDirection(gesture, point(100, 310, 2), 400), 0);
});

test("quick flicks can commit in either direction, while slow or reversed swipes snap back", () => {
  const left = start();
  movePageSwipe(left, point(152));
  assert.equal(pageSwipeDirection(left, point(152), 100), 1);
  assert.equal(pageSwipeDirection(left, point(152), 110), 0);
  assert.equal(pageSwipeDirection(left, point(153), 70), 0);
  movePageSwipe(left, point(130));
  assert.equal(pageSwipeDirection(left, point(152), 100), 0);

  const right = start();
  movePageSwipe(right, point(260));
  assert.equal(pageSwipeDirection(right, point(260), 100), -1);
});

test("the indicator interpolates between tabs and stays at the endpoint on resisted drags", () => {
  assert.deepEqual(pageSwipeOffset(-100, 400, 2, 5), {
    offset: -100,
    highlight: 225,
  });
  assert.deepEqual(pageSwipeOffset(100, 400, 2, 5), {
    offset: 100,
    highlight: 175,
  });
  assert.deepEqual(pageSwipeOffset(-500, 400, 2, 5), {
    offset: -400,
    highlight: 300,
  });
  assert.deepEqual(pageSwipeOffset(100, 400, 0, 5), {
    offset: 18,
    highlight: 0,
  });
  assert.deepEqual(pageSwipeOffset(-400, 400, 4, 5), {
    offset: -48,
    highlight: 400,
  });
});
