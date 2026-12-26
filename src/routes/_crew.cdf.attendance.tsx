import { createFileRoute } from "@tanstack/react-router";
import { CdfPage } from "@/components/cdf/page";

const metadata = { title: "出席表｜CDF 課務紀錄" };

function Page() {
  return <CdfPage section="attendance" />;
}

export const Route = createFileRoute("/_crew/cdf/attendance")({
  component: Page,
  head: () => ({ meta: [metadata] }),
});
