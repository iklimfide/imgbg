import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { NO_INDEX } from "@/lib/seo";
import { getSession } from "@/lib/session";

export const metadata: Metadata = {
  title: "Kayıt ol",
  description: "Ücretsiz imgBG.net hesabı oluştur; kalıcı arşiv ve daha fazla alan.",
  robots: NO_INDEX,
  alternates: { canonical: "/kayit" },
};

export default async function KayitPage() {
  const session = await getSession();
  if (session?.user) {
    redirect("/");
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold sm:text-3xl">Kayıt ol</h1>
      <AuthForm mode="kayit" />
      <p className="text-center text-sm text-slate-500 dark:text-slate-400">
        Hesabın var mı?{" "}
        <Link href="/giris" className="text-violet-600">
          Giriş yap
        </Link>
      </p>
    </div>
  );
}
