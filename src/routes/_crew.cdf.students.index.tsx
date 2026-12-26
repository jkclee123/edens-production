import { createFileRoute } from "@tanstack/react-router";
import { CdfPage } from "@/components/cdf/page";

const metadata = { title: "學生｜CDF 課務紀錄" };

function Page() {
  return <CdfPage section="students" />;
}

export const Route = createFileRoute("/_crew/cdf/students/")({
  component: Page,
  head: () => ({ meta: [metadata] }),
});
