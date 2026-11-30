"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { HeaderBrand } from "@/components/HeaderBrand";
import { HeaderMenu } from "@/components/HeaderMenu";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SITE_NAME } from "@/lib/site";

function isSharePath(pathname: string) {
  return /^\/[a-z0-9]{8}$/i.test(pathname);
}

export function HeaderChrome({
  signedIn,
  isAdmin,
  username,
}: {
  signedIn: boolean;
  isAdmin: boolean;
  username?: string;
}) {
  const pathname = usePathname();
  if (!signedIn && isSharePath(pathname)) {
    return <GuestShareHeader />;
  }

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-[#f3f5fb] dark:border-slate-800 dark:bg-slate-950">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:h-16 sm:px-6">
        <HeaderBrand />
        <HeaderMenu signedIn={signedIn} isAdmin={isAdmin} username={username} />
      </div>
    </header>
  );
}

function GuestShareHeader() {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950">
      <div className="relative flex h-12 items-center px-3 sm:h-14 sm:px-5">
        <div className="relative z-10 flex items-center gap-1" ref={rootRef}>
          <button
            type="button"
            aria-expanded={open}
            aria-label="Menü"
            onClick={() => setOpen((value) => !value)}
            className="inline-flex h-10 w-10 items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
              {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
          <Link
            href="/#sss"
            className="guest-bar-label px-1 text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
          >
            Hakkında
          </Link>
          {open ? (
            <div className="absolute left-0 top-full z-30 mt-1 w-52 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
              <Link
                href="/#sss"
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center rounded-xl px-3 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                SSS
              </Link>
              <div className="flex min-h-11 items-center justify-between gap-2 rounded-xl px-3 text-sm text-slate-700 dark:text-slate-200">
                <span>Tema</span>
                <ThemeToggle />
              </div>
              <Link
                href="/kayit"
                onClick={() => setOpen(false)}
                className="flex min-h-11 items-center rounded-xl px-3 text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Kayıt ol
              </Link>
            </div>
          ) : null}
        </div>

        <Link
          href="/"
          className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5"
        >
          <Image src="/logo.png" alt="" width={28} height={28} className="h-7 w-7 rounded-md" priority />
          <span className="text-[17px] font-semibold tracking-tight text-sky-500 sm:text-lg">{SITE_NAME.replace(".net", "")}</span>
        </Link>

        <div className="ml-auto z-10 flex items-center gap-1 sm:gap-3">
          <Link
            href="/"
            aria-label="Yükle"
            className="inline-flex h-10 items-center gap-1.5 px-1.5 text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M7 17a4 4 0 0 1 .4-8 5.5 5.5 0 0 1 10.6 1.5A3.5 3.5 0 0 1 17 17" strokeLinejoin="round" />
              <path d="M12 16V9M9.5 11.5 12 9l2.5 2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="guest-bar-label">Yükle</span>
          </Link>
          <Link
            href="/giris"
            aria-label="Giriş"
            className="inline-flex h-10 items-center gap-1.5 px-1.5 text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="8" r="3.2" />
              <path d="M5.5 19c1.2-3 3.5-4.5 6.5-4.5s5.3 1.5 6.5 4.5" strokeLinecap="round" />
            </svg>
            <span className="guest-bar-label">Giriş</span>
          </Link>
        </div>
      </div>
    </header>
  );
}
