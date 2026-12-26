import { createFileRoute, Outlet } from "@tanstack/react-router";
import { CdfWorkspace } from "@/components/cdf/workspace";
export const Route = createFileRoute("/_crew/cdf")({
  component: () => (
    <CdfWorkspace>
      <Outlet />
    </CdfWorkspace>
  ),
});
