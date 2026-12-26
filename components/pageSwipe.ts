export type SwipeDirection = -1 | 0 | 1;

const EDGE_INSET = 24;
const LOCK_DISTANCE = 10;
const FLICK_DISTANCE = 48;
const FLICK_SPEED = 0.45;
const FLICK_DURATION = 250;
const EXCLUDED_TARGETS = [
  "[data-no-page-swipe]",
  "[data-draggable-item]",
  '[draggable="true"]',
  "dialog",
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  "form",
  "button",
  "input",
  "select",
  "textarea",
  "label",
  "summary",
  "[contenteditable]",
  '[role="button"]',
  '[role="slider"]',
].join(", ");

interface SwipePoint {
  identifier: number;
  clientX: number;
  clientY: number;
}

export interface PageSwipeGesture {
  start: SwipePoint;
  startTime: number;
  width: number;
  horizontal: boolean;
  minDx: number;
  maxDx: number;
}

export function pageSwipeIndex(
  pathname: string,
  items: ReadonlyArray<{ section: string }>
) {
  // Student and teacher details can contain editing actions.
  if (/^\/cdf\/(students|teachers)\/[^/]+/.test(pathname)) return -1;
  const section = pathname.split("/")[1];
  return items.findIndex((item) => item.section === section);
}

export function canSwipeFrom(
  target: Element,
  page: HTMLElement,
  shell: HTMLElement
) {
  const nav = target.closest("[data-page-swipe-nav]");
  if (!page.contains(target) && !(nav && shell.contains(nav))) return false;
  if (target.closest(EXCLUDED_TARGETS) || (!nav && target.closest("a[href]")))
    return false;

  // Leave a nested horizontal scroller in control even at its scroll limits.
  for (
    let element: Element | null = target;
    element && element !== page && element !== shell;
    element = element.parentElement
  ) {
    if (
      element.scrollWidth > element.clientWidth &&
      /^(auto|scroll)$/.test(getComputedStyle(element).overflowX)
    ) {
      return false;
    }
  }
  return true;
}

export function startPageSwipe(
  point: SwipePoint,
  time: number,
  width: number
): PageSwipeGesture | null {
  if (point.clientX <= EDGE_INSET || point.clientX >= width - EDGE_INSET)
    return null;
  return {
    start: point,
    startTime: time,
    width,
    horizontal: false,
    minDx: 0,
    maxDx: 0,
  };
}

export function movePageSwipe(gesture: PageSwipeGesture, point: SwipePoint) {
  if (point.identifier !== gesture.start.identifier)
    return { status: "cancel" } as const;

  const dx = point.clientX - gesture.start.clientX;
  if (!gesture.horizontal) {
    const dy = point.clientY - gesture.start.clientY;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < LOCK_DISTANCE)
      return { status: "pending" } as const;
    if (Math.abs(dy) >= Math.abs(dx)) return { status: "cancel" } as const;
    gesture.horizontal = true;
  }
  gesture.minDx = Math.min(gesture.minDx, dx);
  gesture.maxDx = Math.max(gesture.maxDx, dx);
  return { status: "drag", dx } as const;
}

export function pageSwipeDirection(
  gesture: PageSwipeGesture,
  point: SwipePoint,
  time: number
): SwipeDirection {
  if (!gesture.horizontal || gesture.start.identifier !== point.identifier)
    return 0;
  const dx = point.clientX - gesture.start.clientX;
  const distance = Math.abs(dx);
  const elapsed = Math.max(1, time - gesture.startTime);
  const reversed = dx < 0 ? dx - gesture.minDx : gesture.maxDx - dx;
  const flick =
    distance >= FLICK_DISTANCE &&
    elapsed <= FLICK_DURATION &&
    distance / elapsed >= FLICK_SPEED &&
    reversed < LOCK_DISTANCE;
  if (distance < gesture.width / 2 && !flick) return 0;
  return dx < 0 ? 1 : -1;
}

export function pageSwipeOffset(
  dx: number,
  width: number,
  index: number,
  count: number
) {
  const neighbor = index + (dx < 0 ? 1 : -1);
  const hasNeighbor = neighbor >= 0 && neighbor < count;
  const bound = hasNeighbor ? width : 48;
  const distance = hasNeighbor ? dx : dx * 0.18;
  const offset = Math.max(-bound, Math.min(bound, distance));
  return {
    offset,
    highlight: (index - (hasNeighbor ? offset / width : 0)) * 100,
  };
}
