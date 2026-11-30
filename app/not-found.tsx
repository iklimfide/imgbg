import type { Metadata } from "next";
import { SharePromo } from "@/components/SharePromo";
import { NO_INDEX } from "@/lib/seo";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: { absolute: `Süre doldu · ${SITE_NAME}` },
  robots: NO_INDEX,
};

export default function NotFound() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      <div className="space-y-2 text-center text-lg font-medium text-slate-700 dark:text-slate-200 sm:text-xl">
        <p>Bu medyanın süresi dolmuş.</p>
        <p>Lütfen link sahibi ile iletişime geçiniz.</p>
      </div>
      <SharePromo />
    </div>
  );
}
