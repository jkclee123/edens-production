import { createFileRoute } from "@tanstack/react-router";
import { CdfPage } from "@/components/cdf/page";

const metadata = { title: "時間表｜CDF 課務紀錄" };

function Page() {
  return <CdfPage section="schedule" />;
}

export const Route = createFileRoute("/_crew/cdf/schedule")({
  component: Page,
  head: () => ({ meta: [metadata] }),
});
