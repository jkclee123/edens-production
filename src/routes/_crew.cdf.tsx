import { createFileRoute, Outlet } from "@tanstack/react-router";
import CdfLayout from "@/src/views/CdfLayout";
export const Route = createFileRoute("/_crew/cdf")({
  component: () => (
    <CdfLayout>
      <Outlet />
    </CdfLayout>
  ),
});
