import { useLocation, useRouterState } from "@tanstack/react-router";

export function usePathname() {
  return useLocation({ select: (location) => location.pathname });
}
export function useSearchParams() {
  const location = useLocation();
  return new URLSearchParams(location.searchStr);
}

export function usePendingPage() {
  return useRouterState({
    select: ({ isLoading, location, resolvedLocation }) => {
      const from = resolvedLocation?.pathname.replace(/\/$/, "");
      const to = location.pathname.replace(/\/$/, "");
      return isLoading && from && from !== to
        ? { from, to }
        : undefined;
    },
    structuralSharing: true,
  });
}

export function callbackPath(input: string) {
  let url: URL;
  try {
    url = new URL(input, "https://app.invalid");
  } catch {
    return "/todo";
  }
  if (
    url.origin !== "https://app.invalid" ||
    !/^\/(?:todo|inventory|notice|settings\/[\w-]+|cdf(?:\/[\w%-]+){0,2})$/.test(
      url.pathname
    )
  )
    return "/todo";
  const dates = url.searchParams.getAll("date");
  return url.pathname === "/cdf/attendance" &&
    dates.length === 1 &&
    /^\d{4}-\d{2}-\d{2}$/.test(dates[0])
    ? url.pathname + "?date=" + dates[0]
    : url.pathname;
}
