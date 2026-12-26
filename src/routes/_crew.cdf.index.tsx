import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/_crew/cdf/")({
  beforeLoad: () => {
    throw redirect({ to: "/cdf/attendance" });
  },
});
