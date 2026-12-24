import { CdfWorkspace } from "@/components/cdf/workspace";
import { DailyVerseDivider } from "@/components/ui/DailyVerseDivider";
import type { ReactNode } from "react";

export default function CdfLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto min-w-0 max-w-[105rem] space-y-6">
      <h1 className="text-2xl md:text-3xl font-bold text-foreground font-display tracking-tight">
        CDF
      </h1>
      <DailyVerseDivider />
      <CdfWorkspace>{children}</CdfWorkspace>
    </div>
  );
}
