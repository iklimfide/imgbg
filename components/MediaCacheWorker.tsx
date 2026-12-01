"use client";

import { useEffect } from "react";
import { isMobileUpload, shouldUseOriginPut } from "@/lib/private-mode";

export function MediaCacheWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || isMobileUpload()) {
      return;
    }
    void shouldUseOriginPut().then((originOnly) => {
      if (originOnly) {
        return;
      }
      void navigator.serviceWorker.register("/imgbg-sw.js").catch(() => undefined);
    });
  }, []);
  return null;
}
