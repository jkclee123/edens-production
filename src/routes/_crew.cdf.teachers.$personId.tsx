import { createFileRoute } from "@tanstack/react-router";
import { CdfPage } from "@/components/cdf/page";

function Page() {
  const { personId } = Route.useParams();
  return <CdfPage section="teachers" personId={personId} />;
}

export const Route = createFileRoute("/_crew/cdf/teachers/$personId")({
  component: Page,
});
