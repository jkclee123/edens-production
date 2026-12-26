import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { useRouter } from "@tanstack/react-router";
import { navItems } from "./Nav";
import {
  canSwipeFrom,
  movePageSwipe,
  pageSwipeDirection,
  pageSwipeIndex,
  pageSwipeOffset,
  startPageSwipe,
  type PageSwipeGesture,
  type SwipeDirection,
} from "./pageSwipe";

const MOBILE_VIEWPORT = "(width < 64rem)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
const OPEN_DIALOG = 'dialog[open], [aria-modal="true"]';
const SNAP_DURATION = 220;
const CLICK_SUPPRESSION_DURATION = 500;

type CrewDestination = (typeof navItems)[number]["to"];

export function crewPagePath(to: CrewDestination) {
  return to === "/cdf" ? "/cdf/attendance" : to;
}

interface PageMotion {
  phase: "dragging" | "settling" | "navigating";
  destination?: CrewDestination;
  offset: number;
  frame?: number;
  animation?: Animation;
}

function translate(offset: number) {
  return `translate3d(${offset}px, 0, 0)`;
}

export function usePageSwipe() {
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const swipeRegionRef = useRef<HTMLElement>(null);
  const [preview, setPreview] = useState<{
    index: number;
    side: number;
  } | null>(null);
  const suppressClickUntil = useRef(-Infinity);
  const resetAfterHandoff = useRef(false);

  // Remove the slide transform in the same commit that makes the pane active.
  useLayoutEffect(() => {
    if (!preview && resetAfterHandoff.current) {
      resetAfterHandoff.current = false;
      pageRef.current?.style.removeProperty("transform");
      ref.current?.style.removeProperty("--swipe-highlight");
    }
  }, [preview]);

  useEffect(() => {
    const shell = ref.current;
    const page = pageRef.current;
    const swipeRegion = swipeRegionRef.current;
    if (!shell || !page || !swipeRegion) return;
    const surface = shell;
    const content = page;
    const region = swipeRegion;
    const mobile = window.matchMedia(MOBILE_VIEWPORT);
    const reducedMotion = window.matchMedia(REDUCED_MOTION);
    let gesture: PageSwipeGesture | null = null;
    let motion: PageMotion | undefined;

    function clearMotion(handingOff = false) {
      if (!motion) return;
      if (motion.frame !== undefined) cancelAnimationFrame(motion.frame);
      motion.animation?.cancel();
      motion = undefined;
      surface.removeAttribute("data-swiping");
      if (handingOff) {
        resetAfterHandoff.current = true;
      } else {
        surface.style.removeProperty("--swipe-highlight");
        content.style.removeProperty("transform");
      }
      setPreview(null);
    }

    function abort() {
      gesture = null;
      clearMotion();
    }

    function setHighlight(percent: number) {
      surface.style.setProperty("--swipe-highlight", `${percent}%`);
    }

    function showPreview(index: number, side: number) {
      const next = index + side;
      if (!side || !navItems[next]) {
        setPreview(null);
        return;
      }
      setPreview((previous) =>
        previous?.index === next ? previous : { index: next, side }
      );
    }

    function animate(current: PageMotion, from: number, to: number) {
      content.style.transform = translate(to);
      if (from === to || typeof content.animate !== "function") return;
      current.animation = content.animate(
        [{ transform: translate(from) }, { transform: translate(to) }],
        { duration: SNAP_DURATION, easing: "ease-out" }
      );
      return current.animation.finished.catch(() => undefined);
    }

    async function settle(active: PageSwipeGesture, direction: SwipeDirection) {
      const location = router.state.resolvedLocation ?? router.state.location;
      const index = pageSwipeIndex(location.pathname, navItems);
      const destination = index + direction;
      const target =
        index !== -1 && direction !== 0 ? navItems[destination] : undefined;
      const current = motion;
      if (!current) {
        if (target) await router.navigate({ to: target.to });
        return;
      }
      if (current.frame !== undefined) cancelAnimationFrame(current.frame);
      current.frame = undefined;
      current.phase = "settling";
      surface.removeAttribute("data-swiping");
      if (target) showPreview(index, direction);
      setHighlight((target ? destination : index) * 100);

      try {
        await animate(
          current,
          current.offset,
          target ? -direction * active.width : 0
        );
        if (motion !== current || !target) return;
        current.phase = "navigating";
        current.destination = target.to;
        await router.navigate({ to: target.to });
      } finally {
        if (motion === current) clearMotion(current.phase === "navigating");
      }
    }

    function finish(direction: SwipeDirection) {
      const active = gesture;
      gesture = null;
      if (!active?.horizontal) return;
      suppressClickUntil.current =
        performance.now() + CLICK_SUPPRESSION_DURATION;
      void settle(active, direction).catch(() => undefined);
    }

    function start(event: TouchEvent) {
      if (event.touches.length !== 1) {
        finish(0);
        return;
      }
      suppressClickUntil.current = -Infinity;
      if (
        motion ||
        !mobile.matches ||
        router.state.status !== "idle" ||
        !(event.target instanceof Element) ||
        !canSwipeFrom(event.target, region, surface) ||
        document.querySelector(OPEN_DIALOG) ||
        (window.visualViewport?.scale ?? 1) > 1
      ) {
        return;
      }
      const location = router.state.resolvedLocation ?? router.state.location;
      if (pageSwipeIndex(location.pathname, navItems) === -1) return;
      gesture = startPageSwipe(
        event.touches[0],
        event.timeStamp,
        document.documentElement.clientWidth || window.innerWidth
      );
    }

    function move(event: TouchEvent) {
      if (!gesture) return;
      if (!event.cancelable || event.touches.length !== 1) {
        finish(0);
        return;
      }
      const result = movePageSwipe(gesture, event.touches[0]);
      if (result.status === "cancel") finish(0);
      if (result.status !== "drag") return;
      event.preventDefault();
      if (reducedMotion.matches) return;

      const current = (motion ??= { phase: "dragging", offset: 0 });
      const location = router.state.resolvedLocation ?? router.state.location;
      const index = pageSwipeIndex(location.pathname, navItems);
      const { offset, highlight } = pageSwipeOffset(
        result.dx,
        gesture.width,
        index,
        navItems.length
      );
      if (current.frame !== undefined) cancelAnimationFrame(current.frame);
      current.frame = requestAnimationFrame(() => {
        current.frame = undefined;
        current.offset = offset;
        showPreview(index, -Math.sign(offset));
        surface.setAttribute("data-swiping", "");
        content.style.transform = translate(offset);
        setHighlight(highlight);
      });
    }

    function end(event: TouchEvent) {
      const active = gesture;
      if (!active) return;
      const touch = Array.from(event.changedTouches).find(
        ({ identifier }) => identifier === active.start.identifier
      );
      finish(
        touch && event.touches.length === 0
          ? pageSwipeDirection(active, touch, event.timeStamp)
          : 0
      );
    }

    function cancel() {
      finish(0);
    }

    const unsubscribe = router.subscribe(
      "onBeforeNavigate",
      ({ fromLocation, toLocation, hrefChanged }) => {
        if (
          !hrefChanged &&
          fromLocation?.state.__TSR_key === toLocation.state.__TSR_key
        )
          return;
        if (motion?.phase === "navigating" && motion.destination) {
          const to = motion.destination;
          const href = toLocation.href.replace(/\/$/, "");
          if (href === to || href === crewPagePath(to)) return;
        }
        abort();
      }
    );
    mobile.addEventListener("change", abort);
    reducedMotion.addEventListener("change", abort);
    // React's passive touchmove listener cannot claim a horizontal gesture.
    document.addEventListener("touchstart", start, {
      capture: true,
      passive: true,
    });
    surface.addEventListener("touchmove", move, { passive: false });
    surface.addEventListener("touchend", end);
    surface.addEventListener("touchcancel", cancel);
    return () => {
      unsubscribe();
      mobile.removeEventListener("change", abort);
      reducedMotion.removeEventListener("change", abort);
      document.removeEventListener("touchstart", start, true);
      surface.removeEventListener("touchmove", move);
      surface.removeEventListener("touchend", end);
      surface.removeEventListener("touchcancel", cancel);
      abort();
    };
  }, [router]);

  function onPointerDownCapture(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "touch") suppressClickUntil.current = -Infinity;
  }

  function onClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (event.detail === 0 || performance.now() > suppressClickUntil.current)
      return;
    suppressClickUntil.current = -Infinity;
    event.preventDefault();
    event.stopPropagation();
  }

  return {
    pageRef,
    swipeRegionRef,
    preview,
    surfaceProps: { ref, onPointerDownCapture, onClickCapture },
  };
}
