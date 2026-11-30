"use client";

import { useEffect, useRef, useState } from "react";

const OPEN_MS = 10_000;

export function OnceGone() {
  return (
    <div className="rounded-3xl bg-slate-950 px-6 py-16 text-center text-white">
      <p className="text-lg font-semibold">Bu içerik bir kez görüntülendi</p>
      <p className="mt-2 text-sm text-slate-300">Tek kullanımlık paylaşım sona erdi.</p>
    </div>
  );
}

export function OnceReveal({
  kod,
  type,
}: {
  kod: string;
  type: "image" | "video" | "audio";
}) {
  const [open, setOpen] = useState(false);
  const [gone, setGone] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const src = `/api/media/${kod}?once=1`;

  function hide() {
    videoRef.current?.pause();
    audioRef.current?.pause();
    setOpen(false);
    setGone(true);
  }

  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(hide, OPEN_MS);
    return () => window.clearTimeout(timer);
  }, [open]);

  function show() {
    if (gone) {
      return;
    }
    setOpen(true);
    window.setTimeout(() => {
      void videoRef.current?.play().catch(() => undefined);
      void audioRef.current?.play().catch(() => undefined);
    }, 50);
  }

  if (gone && !open) {
    return <OnceGone />;
  }

  if (!open) {
    return (
      <div className="rounded-3xl bg-slate-950 px-6 py-12 text-center text-white">
        <p className="text-lg font-semibold">Tek kullanımlık içerik</p>
        <p className="mt-2 text-sm text-slate-300">Bir kez açılır.</p>
        <button
          type="button"
          className="mt-6 inline-flex min-h-12 items-center justify-center rounded-xl bg-white px-6 text-sm font-semibold text-slate-900 hover:bg-slate-100"
          onClick={show}
        >
          Görüntüle
        </button>
      </div>
    );
  }

  return (
    <div
      className="rounded-3xl bg-slate-950 px-4 py-6 text-center text-white [-webkit-touch-callout:none]"
      onContextMenu={(event) => event.preventDefault()}
    >
      <div className="relative mx-auto max-w-full">
        {type === "video" ? (
          <video
            ref={videoRef}
            src={src}
            playsInline
            autoPlay
            className="mx-auto max-h-[70vh] w-full rounded-2xl bg-black"
            onError={hide}
            controls={false}
          />
        ) : type === "audio" ? (
          <audio ref={audioRef} src={src} autoPlay className="w-full" onError={hide} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={src}
            alt=""
            draggable={false}
            className="mx-auto max-h-[70vh] max-w-full rounded-2xl object-contain"
            onError={hide}
          />
        )}
      </div>
    </div>
  );
}
