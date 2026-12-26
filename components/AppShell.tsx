import { lazy, Suspense, useEffect, type ReactNode } from "react";
import {
  CatchBoundary,
  Link,
  useMatches,
  useRouter,
} from "@tanstack/react-router";
import { usePathname, usePendingPage } from "@/lib/navigation";
import { useSession } from "@/lib/session";
import { Nav, navItems } from "./Nav";
import { CrewPageContext, CrewPageLoading, LoadingPage } from "./Loading";
import { DailyVerseDivider } from "./ui/DailyVerseDivider";
import { crewPagePath, usePageSwipe } from "./usePageSwipe";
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

function usePreloadNeighbors() {
  const router = useRouter();
  const section = usePathname().split("/")[1];
  useEffect(() => {
    if (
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
      const route = router.routesByPath[crewPagePath(item.to)];
      void router.loadRouteChunk(route)?.catch(() => undefined);
      if (item.to === "/cdf") void loadCdfWorkspace().catch(() => undefined);
    }
  }, [router, section]);
}

function CrewPane({
  path,
  side,
  cdf,
  children,
}: {
  path: string;
  side?: number;
  cdf?: boolean;
  children: ReactNode;
}) {
  const previewing = side !== undefined;
  return (
    <div
      inert={previewing || undefined}
      aria-hidden={previewing || undefined}
      className={`${pageGutters}${previewing ? " absolute inset-0 overflow-hidden bg-background" : ""}`}
      style={
        previewing ? { transform: `translateX(${side * 100}%)` } : undefined
      }
    >
      <div className={`mx-auto min-w-0 ${pageWidth(path)}`}>
        <CatchBoundary
          getResetKey={() => path}
          errorComponent={previewing ? CrewPageLoading : undefined}
        >
          <Suspense fallback={<CrewPageLoading />}>
            {cdf ? (
              <CdfWorkspace previewing={previewing}>{children}</CdfWorkspace>
            ) : (
              children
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
  const { data: session } = useSession();
  if (!session) return <LoadingPage />;
  return <SignedInShell>{children}</SignedInShell>;
}

function SignedInShell({ children }: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname().replace(/\/$/, "");
  const section = pathname.split("/")[1];
  const title =
    settingsTitles[pathname] ??
    navItems.find((item) => item.section === section)?.label;
  const pending = usePendingPage();
  const pendingPage =
    pending && !(section === "cdf" && pending.from.split("/")[1] === "cdf");
  usePreloadNeighbors();
  const { pageRef, swipeRegionRef, preview, surfaceProps } = usePageSwipe();
  const { leafPath, inCdf } = useMatches({
    select: (matches) => {
      const leaf = matches.at(-1);
      return {
        leafPath:
          leaf?.status === "success" && !leaf._notFound
            ? leaf.fullPath
            : undefined,
        inCdf: matches.some(
          (match) =>
            match.routeId === "/_crew/cdf" && match.status === "success"
        ),
      };
    },
    structuralSharing: true,
  });

  // The router still owns matching, redirects and the outlet for nested pages.
  // The five swipe entry views share keyed panes with their previews.
  const active = navItems.find(
    ({ to }) => crewPagePath(to) === leafPath && (to !== "/cdf" || inCdf)
  );
  const activePath = inCdf ? "/cdf" : (active?.to ?? "outlet");
  const previewPath = preview ? navItems[preview.index].to : undefined;
  const panes =
    previewPath && previewPath !== activePath
      ? [activePath, previewPath]
      : [activePath];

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
              {title && (
                <h1 className="text-2xl md:text-3xl font-bold text-foreground font-display tracking-tight">
                  {title}
                </h1>
              )}
              <DailyVerseDivider />
            </div>
          </div>
          <CrewPageContext.Provider value={true}>
            <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
              <div ref={pageRef} className="crew-page-body relative flex-1">
                {pendingPage && !preview ? (
                  <CrewPane path={pathname}>
                    <CrewPageLoading />
                  </CrewPane>
                ) : (
                  panes.map((path) => {
                    const side =
                      path === previewPath ? preview?.side : undefined;
                    const view =
                      path === previewPath || path === active?.to
                        ? path
                        : undefined;
                    const Page =
                      view &&
                      router.routesByPath[crewPagePath(view)]?.options
                        .component;
                    return (
                      <CrewPane
                        key={path}
                        path={path === "outlet" ? pathname : path}
                        side={side}
                        cdf={path === "/cdf"}
                      >
                        {Page ? (
                          <Page />
                        ) : side !== undefined ? (
                          <CrewPageLoading />
                        ) : (
                          children
                        )}
                      </CrewPane>
                    );
                  })
                )}
              </div>
            </div>
          </CrewPageContext.Provider>
        </div>
      </main>
    </div>
  );
}
