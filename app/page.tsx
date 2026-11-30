import type { Metadata } from "next";
import { Faq } from "@/components/Faq";
import { JsonLd } from "@/components/JsonLd";
import { UploadPanel } from "@/components/UploadPanel";
import { isAdminEmail } from "@/lib/admin";
import { homeJsonLd } from "@/lib/seo";
import { getSession } from "@/lib/session";
import { SITE_TITLE } from "@/lib/site";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ tur?: string }>;
}) {
  const session = await getSession();
  const { tur } = await searchParams;

  return (
    <div className="space-y-10 pb-4">
      <h1 className="sr-only">{SITE_TITLE}</h1>
      <JsonLd data={homeJsonLd()} />
      <UploadPanel
        member={Boolean(session?.user)}
        admin={isAdminEmail(session?.user?.email)}
        initialKind={tur === "video" ? "video" : tur === "ses" || tur === "audio" ? "audio" : "image"}
      />
      <Faq />
    </div>
  );
}
