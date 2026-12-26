import { createFileRoute } from "@tanstack/react-router";
import { CdfPage } from "@/components/cdf/page";

const metadata = { title: "教師｜CDF 課務紀錄" };

function Page() {
  return <CdfPage section="teachers" />;
}

export const Route = createFileRoute("/_crew/cdf/teachers/")({
  component: Page,
  head: () => ({ meta: [metadata] }),
});
