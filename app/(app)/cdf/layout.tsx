import { CdfWorkspace } from "@/components/cdf/workspace";
import type { ReactNode } from "react";

export default function CdfLayout({ children }: { children: ReactNode }) {
  return <CdfWorkspace>{children}</CdfWorkspace>;
}
