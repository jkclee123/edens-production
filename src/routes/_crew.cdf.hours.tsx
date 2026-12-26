import { createFileRoute } from "@tanstack/react-router";
import { CdfPage } from "@/components/cdf/page";

const metadata = { title: "時數｜CDF 課務紀錄" };

function Page() {
  return <CdfPage section="hours" />;
}

export const Route = createFileRoute("/_crew/cdf/hours")({
  component: Page,
  head: () => ({ meta: [metadata] }),
});
