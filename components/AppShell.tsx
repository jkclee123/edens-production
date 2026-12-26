import {
  lazy,
  Suspense,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  CatchBoundary,
  Link,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { CircleUserRound, LogOut, UserRound } from "lucide-react";
import { usePathname } from "@/lib/navigation";
import { signOut, useSession } from "@/lib/session";
import { useQuery } from "@/lib/data";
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
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const { data: session, status } = useSession();
  const accountRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const currentUser = useQuery("users.getCurrent", {});
  const ready = status !== "loading" && Boolean(session);
  const enteringCdf = useRouterState({
    select: ({ isLoading, location, resolvedLocation }) =>
      isLoading &&
      location.pathname.split("/")[1] === "cdf" &&
      resolvedLocation?.pathname.split("/")[1] !== "cdf",
  });
  usePreloadNeighbors(ready);
  const { pageRef, preview, surfaceProps } = usePageSwipe(
    ready,
    isUserMenuOpen
  );

  useEffect(() => {
    if (!isUserMenuOpen) return;

    function handleOutsidePointer(event: PointerEvent) {
      if (!accountRef.current?.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    }

    document.addEventListener("pointerdown", handleOutsidePointer);
    return () =>
      document.removeEventListener("pointerdown", handleOutsidePointer);
  }, [isUserMenuOpen]);

  if (status === "loading" || !session) {
    return <LoadingPage />;
  }

  return (
    <div
      {...surfaceProps}
      className="flex h-dvh flex-col bg-background pt-safe max-lg:overflow-x-clip"
    >
      <header className="pointer-events-none relative z-30 flex h-14 shrink-0 items-center justify-end pr-[max(1rem,env(safe-area-inset-right))]">
        <Link
          to="/todo"
          className="pointer-events-auto absolute left-1/2 h-full w-24 -translate-x-1/2 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-light"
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

        <div
          ref={accountRef}
          className="pointer-events-auto relative"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setIsUserMenuOpen(false);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && isUserMenuOpen) {
              setIsUserMenuOpen(false);
              menuButtonRef.current?.focus();
            }
          }}
        >
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
            className="flex size-11 items-center justify-center rounded-lg text-text-muted hover:bg-surface-elevated hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-light motion-safe:transition-colors"
            aria-label="帳戶選單"
            aria-expanded={isUserMenuOpen}
            aria-controls={menuId}
          >
            <CircleUserRound className="size-5" aria-hidden="true" />
          </button>

          <div
            id={menuId}
            hidden={!isUserMenuOpen}
            className="absolute right-0 top-full mt-2 max-h-[calc(100dvh-4rem-env(safe-area-inset-top)-max(env(safe-area-inset-bottom),var(--crew-bottom-clearance,0px)))] w-56 max-w-[calc(100vw-2rem)] overflow-auto rounded-lg border border-border bg-surface-elevated p-2 shadow-lg motion-safe:animate-slide-down"
          >
            <div className="mb-2 border-b border-border px-3 py-2">
              <p className="truncate text-sm font-medium text-foreground">
                {currentUser?.name ?? session.user.name}
              </p>
              <p className="truncate text-xs text-text-muted">
                {session.user.email}
              </p>
            </div>

            <Link
              to="/settings/profile"
              onClick={() => {
                setIsUserMenuOpen(false);
                menuButtonRef.current?.focus();
              }}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-light"
            >
              <UserRound
                className="size-4 text-text-muted"
                aria-hidden="true"
              />
              帳戶
            </Link>

            <button
              type="button"
              onClick={() => {
                setIsUserMenuOpen(false);
                menuButtonRef.current?.focus();
                void signOut();
              }}
              className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-error hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-light"
            >
              <LogOut className="size-4" aria-hidden="true" />
              登出
            </button>
          </div>
        </div>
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
