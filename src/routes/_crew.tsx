import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { AppShell } from "@/components/AppShell";
import { SessionContext } from "@/lib/session";
import { callbackPath } from "@/lib/navigation";
import { useLiveUpdates } from "@/lib/data";

const getCrewSession = createServerFn({ method: "GET" }).handler(async () => {
  setResponseHeader("Cache-Control", "private, no-store");
  const { env } = await import("cloudflare:workers");
  const { readSession } = await import("@/server/auth");
  return readSession(getRequest(), env as import("@/server/env").Env);
});

export const Route = createFileRoute("/_crew")({
  beforeLoad: async ({ location }) => {
    const session = await getCrewSession();
    if (!session)
      throw redirect({
        href:
          "/login?callbackUrl=" +
          encodeURIComponent(callbackPath(location.href)),
      });
    return { session };
  },
  component: Crew,
});

function Crew() {
  const { session } = Route.useRouteContext();
  useLiveUpdates(session.expiresAt);
  return (
    <SessionContext.Provider value={session}>
      <AppShell>
        <Outlet />
      </AppShell>
    </SessionContext.Provider>
  );
}
