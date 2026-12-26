import { lazy, Suspense, useEffect, type ReactNode } from "react";
import { CatchBoundary, Link, useRouter } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { usePathname, usePendingPage } from "@/lib/navigation";
import { signOut, useSession } from "@/lib/session";
import { Button } from "./ui/Button";
import { Nav, navItems } from "./Nav";
import { CrewPageContext, CrewPageLoading, LoadingPage } from "./Loading";
import { DailyVerseDivider } from "./ui/DailyVerseDivider";
import { usePageSwipe } from "./usePageSwipe";
import logo from "@/src/crew.png";

const loadCdfWorkspace = () => import("./cdf/workspace");
const CdfWorkspace = lazy(async () => ({
  default: (await loadCdfWorkspace()).CdfWorkspace,
}));

const pageGutters =
  "pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] lg:px-6 lg:pr-[max(1.5rem,env(safe-area-inset-right))]";

const settingsTitles: Record<string, string> = {
  "/settings/locations": "位置設定",
  "/settings/location-order": "位置排序",
};

function pageWidth(pathname: string) {
  return pathname.split("/")[1] === "cdf" ? "max-w-[105rem]" : "max-w-7xl";
}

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
      if (item.to === "/cdf") void loadCdfWorkspace().catch(() => undefined);
    }
  }, [ready, router, section]);
}

// Only mount the adjacent page during a drag. Leave the active route and
// browser history untouched until the gesture commits.
function SwipePreview({ index, side }: { index: number; side: number }) {
  const router = useRouter();
  const { to } = navItems[index];
  const Page = router.routesByPath[previewPath(to)].options.component;
  const fallback = <CrewPageLoading />;
  return (
    <div
      inert
      aria-hidden="true"
      className={`absolute inset-0 overflow-hidden bg-background ${pageGutters}`}
      style={{ transform: `translateX(${side * 100}%)` }}
    >
      <div className={`mx-auto min-w-0 ${pageWidth(to)}`}>
        <CatchBoundary getResetKey={() => to} errorComponent={CrewPageLoading}>
          <Suspense fallback={fallback}>
            {!Page ? (
              fallback
            ) : to === "/cdf" ? (
              <CdfWorkspace>
                <Page />
              </CdfWorkspace>
            ) : (
              <Page />
            )}
          </Suspense>
        </CatchBoundary>
      </div>
    </div>
  );
}

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const { data: session, status } = useSession();
  const ready = status !== "loading" && Boolean(session);
  const pathname = usePathname().replace(/\/$/, "");
  const section = pathname.split("/")[1];
  const title =
    settingsTitles[pathname] ??
    navItems.find((item) => item.section === section)?.label;
  const pending = usePendingPage();
  const pendingPage =
    pending && !(section === "cdf" && pending.from.split("/")[1] === "cdf");
  usePreloadNeighbors(ready);
  const { pageRef, swipeRegionRef, preview, surfaceProps } = usePageSwipe(ready);
  // The swipe stays on screen until the navigation promise settles. Don't
  // mount a second copy of the destination during that handoff.
  const previewingDestination =
    preview && navItems[preview.index].section === section;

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

      <main
        ref={swipeRegionRef}
        className="relative isolate mb-[var(--crew-bottom-clearance,0px)] min-h-0 flex-1 overflow-auto py-6 lg:ml-[calc(var(--spacing-crew-rail)+env(safe-area-inset-left))] lg:pb-[calc(1.5rem+env(safe-area-inset-bottom))]"
      >
        <div className="flex min-h-full flex-col gap-6">
          <div className={pageGutters}>
            <div className={`mx-auto min-w-0 space-y-6 ${pageWidth(pathname)}`}>
              <div className="flex items-center justify-between">
                {title && (
                  <h1 className="text-2xl md:text-3xl font-bold text-foreground font-display tracking-tight">
                    {title}
                  </h1>
                )}
                {pathname === "/settings/profile" && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void signOut()}
                  >
                    <LogOut className="size-4" aria-hidden="true" />
                    登出
                  </Button>
                )}
              </div>
              <DailyVerseDivider />
            </div>
          </div>
          <CrewPageContext.Provider value={true}>
            <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
              <div ref={pageRef} className="crew-page-body relative flex-1">
                <div className={pageGutters}>
                  <div className={`mx-auto min-w-0 ${pageWidth(pathname)}`}>
                    {previewingDestination ? null : pendingPage ? (
                      <CrewPageLoading />
                    ) : (
                      children
                    )}
                  </div>
                </div>
                {preview && <SwipePreview {...preview} />}
              </div>
            </div>
          </CrewPageContext.Provider>
        </div>
      </main>
    </div>
  );
}
