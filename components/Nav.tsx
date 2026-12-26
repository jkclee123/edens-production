import { Link, useRouterState } from "@tanstack/react-router";
import {
  CircleAlert,
  GraduationCap,
  ListChecks,
  LoaderCircle,
  Package,
  Settings,
} from "lucide-react";
import { usePathname } from "@/lib/navigation";

export const navItems = [
  { section: "inventory", to: "/inventory", label: "庫存", icon: Package },
  { section: "notice", to: "/notice", label: "告示", icon: CircleAlert },
  { section: "todo", to: "/todo", label: "待辦事項", icon: ListChecks },
  { section: "cdf", to: "/cdf", label: "CDF", icon: GraduationCap },
  {
    section: "settings",
    to: "/settings/profile",
    label: "設定",
    icon: Settings,
  },
] as const;

export function Nav() {
  const section = usePathname().split("/")[1];
  const enteringCdf = useRouterState({
    select: ({ isLoading, location, resolvedLocation }) =>
      isLoading &&
      location.pathname.split("/")[1] === "cdf" &&
      resolvedLocation?.pathname.split("/")[1] !== "cdf",
  });
  const activeIndex = navItems.findIndex((item) => item.section === section);

  return (
    <nav
      data-page-swipe-nav
      aria-label="主要導覽"
      className="crew-navigation group fixed inset-x-0 max-lg:bottom-[env(safe-area-inset-bottom,0px)] z-20 bg-surface/85 pl-safe pr-safe lg:pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-md lg:inset-y-0 lg:right-auto lg:box-content lg:w-crew-rail lg:overflow-x-hidden lg:overflow-y-auto lg:bg-surface lg:pr-0 lg:pt-safe lg:backdrop-blur-none lg:hover:w-[200px] lg:has-[:focus-visible]:w-[200px] motion-safe:lg:transition-[width] motion-safe:lg:duration-300"
    >
      <div className="relative h-crew-bottom-nav border-t border-border lg:flex lg:h-auto lg:min-h-full lg:border-t-0">
        {activeIndex !== -1 && (
          <div
            aria-hidden="true"
            className="crew-nav-indicator pointer-events-none absolute left-0 top-1 flex w-1/5 justify-center motion-safe:transition-transform motion-safe:duration-[220ms] motion-safe:ease-out lg:hidden"
            style={{
              transform: `translateX(var(--swipe-highlight, ${activeIndex * 100}%))`,
            }}
          >
            <div className="h-14 w-[calc(100%-0.25rem)] max-w-[5.5rem] rounded-2xl bg-surface-elevated" />
          </div>
        )}
        <ul
          role="list"
          className="relative grid grid-cols-5 pt-1 lg:my-auto lg:w-full lg:grid-cols-1 lg:gap-8 lg:px-3 lg:py-4"
        >
          {navItems.map(({ to, label, icon: Icon }, index) => {
            const isActive = index === activeIndex;

            return (
              <li key={to} className="min-w-0">
                <Link
                  to={to}
                  activeOptions={{ includeSearch: false }}
                  aria-current={isActive ? "page" : undefined}
                  className={`mx-auto flex h-14 w-[calc(100%-0.25rem)] max-w-[5.5rem] flex-col items-center justify-center gap-1 rounded-2xl font-medium outline-none focus-visible:ring-2 focus-visible:ring-accent-light focus-visible:ring-inset motion-safe:transition-colors lg:grid lg:h-11 lg:w-full lg:max-w-none lg:grid-cols-[calc(var(--spacing-crew-rail)-1.5rem)_1fr] lg:justify-start lg:gap-0 lg:overflow-hidden ${
                    isActive
                      ? "text-accent-light lg:bg-surface-elevated"
                      : "text-text-muted hover:text-foreground lg:hover:bg-surface-elevated"
                  }`}
                >
                  {to === "/cdf" && enteringCdf ? (
                    <span
                      role="status"
                      className="size-7 shrink-0 lg:justify-self-center"
                    >
                      <LoaderCircle
                        aria-hidden="true"
                        className="size-full animate-spin"
                      />
                      <span className="sr-only">載入中</span>
                    </span>
                  ) : (
                    <Icon
                      aria-hidden="true"
                      className="size-7 shrink-0 lg:justify-self-center"
                      strokeWidth={isActive ? 1.5 : 1}
                    />
                  )}
                  <span className="whitespace-nowrap text-[0.625rem] leading-tight lg:text-sm lg:opacity-0 lg:group-hover:opacity-100 lg:group-has-[:focus-visible]:opacity-100 motion-safe:lg:transition-opacity motion-safe:lg:duration-200">
                    {label}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
