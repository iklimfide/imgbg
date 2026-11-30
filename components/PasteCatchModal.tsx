"use client";

import { useEffect, useRef } from "react";
import { ModalCloseButton } from "@/components/ModalCloseButton";
import { extensionForMime, filesFromClipboard } from "@/lib/clipboard-files";
import { parseHttpUrls } from "@/lib/http-urls";

export function PasteCatchModal({
  open,
  kind,
  onClose,
  onClipboard,
}: {
  open: boolean;
  kind: "image" | "video";
  onClose: () => void;
  onClipboard: (files: File[], text: string) => void | Promise<void>;
}) {
  const padRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => padRef.current?.focus(), 50);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/45 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="paste-modal-title"
        className="relative w-full max-w-md rounded-3xl bg-white p-6 pr-16 shadow-2xl dark:bg-slate-900"
        onClick={(event) => event.stopPropagation()}
      >
        <ModalCloseButton onClick={onClose} />
        <p id="paste-modal-title" className="text-lg font-semibold text-slate-800 dark:text-slate-100">
          Yapıştır
        </p>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Telefonda bu kutuya uzun basıp Yapıştır seçin. {kind === "image" ? "Resim veya bağlantı" : "Video veya bağlantı"}{" "}
          kabul edilir.
        </p>
        <div
          ref={padRef}
          role="textbox"
          tabIndex={0}
          contentEditable
          suppressContentEditableWarning
          aria-label="Yapıştırma alanı"
          onPaste={(event) => {
            const files = filesFromClipboard(event.clipboardData);
            const text = event.clipboardData?.getData("text") ?? "";
            if (!files.length && !text.trim()) {
              return;
            }
            event.preventDefault();
            void onClipboard(files, text);
          }}
          onInput={() => {
            const pad = padRef.current;
            if (!pad) {
              return;
            }
            const text = pad.innerText.trim();
            const imgs = Array.from(pad.querySelectorAll("img"));
            if (!imgs.length && !parseHttpUrls(text).length) {
              return;
            }
            void (async () => {
              const files: File[] = [];
              for (const [index, img] of imgs.entries()) {
                const src = img.getAttribute("src") || "";
                if (!src.startsWith("data:") && !src.startsWith("blob:")) {
                  continue;
                }
                try {
                  const blob = await (await fetch(src)).blob();
                  const mime = blob.type || "image/png";
                  files.push(new File([blob], `yapistir-${index + 1}.${extensionForMime(mime)}`, { type: mime }));
                } catch {
                  /* ignore */
                }
              }
              pad.replaceChildren();
              pad.append("Buraya uzun bas");
              await onClipboard(files, text);
            })();
          }}
          onBeforeInput={(event) => {
            const inputType = (event.nativeEvent as InputEvent).inputType;
            if (!inputType.startsWith("insertFromPaste") && inputType !== "insertFromDrop") {
              event.preventDefault();
            }
          }}
          className="mt-4 min-h-28 w-full rounded-xl border border-dashed border-violet-300 bg-violet-50/70 px-3 py-3 text-sm text-slate-500 outline-none focus:border-violet-500 dark:border-slate-600 dark:bg-slate-950 dark:text-slate-400"
        >
          Buraya uzun bas
        </div>
      </div>
    </div>
  );
}
