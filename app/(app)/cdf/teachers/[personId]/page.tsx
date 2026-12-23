import { CdfPage } from "@/components/cdf/page";

export default async function Page({
  params,
}: {
  params: Promise<{ personId: string }>;
}) {
  const { personId } = await params;
  return <CdfPage section="teachers" personId={personId} />;
}
