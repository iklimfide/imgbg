import type { Metadata } from "next";
import { NO_INDEX } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Perla",
  robots: NO_INDEX,
};

export default function PerlaLayout({ children }: { children: React.ReactNode }) {
  return children;
}
