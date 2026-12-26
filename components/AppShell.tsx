import { lazy, Suspense, useEffect, type ReactNode } from "react";
import {
  CatchBoundary,
  Link,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { usePathname } from "@/lib/navigation";
import { useSession } from "@/lib/session";
import { Nav, navItems } from "./Nav";
import { Loading, LoadingPage } from "./Loading";
import { usePageSwipe } from "./usePageSwipe";
import logo from "@/src/crew.png";

const loadCdfLayout = () => import("@/src/views/CdfLayout");
const CdfLayout = lazy(loadCdfLayout);

function previewPath(to: (typeof navItems)[number]["to"]) {
  return to === "/cdf" ? "/cdf/attendance" : to;
}

function usePreloadNeighbors(ready: boolean) {
  const router = useRouter();
  const section = usePathname().split("/")[1];
  useEffect(() => {
    if (
      !ready ||
      !window.matchMedia(
        "(width < 64rem) and (prefers-reduced-motion: no-preference)"
      ).matches
    )
      return;
    const index = navItems.findIndex((item) => item.section === section);
    if (index < 0) return;
    // Warm code only. Data queries start when a page is actually revealed.
    for (const item of [navItems[index - 1], navItems[index + 1]]) {
      if (!item) continue;
      const route = router.routesByPath[previewPath(item.to)];
      void router.loadRouteChunk(route)?.catch(() => undefined);
      if (item.to === "/cdf") void loadCdfLayout().catch(() => undefined);
    }
  }, [ready, router, section]);
}

function CdfLoading() {
  return (
    <div role="status" className="grid h-full place-items-center">
      <Loading size="lg" message="載入課務紀錄..." />
    </div>
  );
}

// Only mount the adjacent page during a drag. Leave the active route and
// browser history untouched until the gesture commits.
function SwipePreview({ index, side }: { index: number; side: number }) {
  const router = useRouter();
  const { to, label } = navItems[index];
  const Page = router.routesByPath[previewPath(to)].options.component;
  const title = <h1 className="text-2xl font-bold font-display">{label}</h1>;
  const fallback = to === "/cdf" ? <CdfLoading /> : title;
  return (
    <div
      inert
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden bg-background px-3 py-6"
      style={{ transform: `translateX(${side * 100}%)` }}
    >
      <CatchBoundary getResetKey={() => to} errorComponent={() => title}>
        <Suspense fallback={fallback}>
          {!Page ? (
            fallback
          ) : to === "/cdf" ? (
            <CdfLayout>
              <Page />
            </CdfLayout>
          ) : (
            <Page />
          )}
        </Suspense>
      </CatchBoundary>
    </div>
  );
}

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const { data: session, status } = useSession();
  const ready = status !== "loading" && Boolean(session);
  const enteringCdf = useRouterState({
    select: ({ isLoading, location, resolvedLocation }) =>
      isLoading &&
      location.pathname.split("/")[1] === "cdf" &&
      resolvedLocation?.pathname.split("/")[1] !== "cdf",
  });
  usePreloadNeighbors(ready);
  const { pageRef, preview, surfaceProps } = usePageSwipe(ready);

  if (status === "loading" || !session) {
    return <LoadingPage />;
  }

  return (
    <div
      {...surfaceProps}
      className="flex h-dvh flex-col bg-background pt-safe max-lg:overflow-x-clip"
    >
      <header className="pointer-events-none relative z-30 flex h-14 shrink-0 justify-center">
        <Link
          to="/todo"
          className="pointer-events-auto relative h-full w-24 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-light"
        >
          <img
            src={logo}
            alt="Eden's Production"
            width={96}
            height={96}
            fetchPriority="high"
            className="pointer-events-none absolute top-1/2 size-24 -translate-y-1/2 object-contain"
          />
        </Link>
      </header>

      <Nav />

      <div
        ref={pageRef}
        className="relative isolate mb-[var(--crew-bottom-clearance,0px)] min-h-0 flex-1 lg:ml-[calc(var(--spacing-crew-rail)+env(safe-area-inset-left))]"
      >
        <main className="h-full overflow-auto py-6 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] lg:px-6 lg:pr-[max(1.5rem,env(safe-area-inset-right))] lg:pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {enteringCdf ? <CdfLoading /> : children}
        </main>
        {preview && <SwipePreview {...preview} />}
      </div>
    </div>
  );
}
