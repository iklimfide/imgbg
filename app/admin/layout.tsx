import type { Metadata } from "next";
import { NO_INDEX } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Yönetim",
  robots: NO_INDEX,
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
