import type { Metadata } from "next";
import { NO_INDEX } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Galerim",
  robots: NO_INDEX,
};

export default function ProfilLayout({ children }: { children: React.ReactNode }) {
  return children;
}
