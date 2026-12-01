"use client";

import { useEffect } from "react";
import { detectPrivateMode } from "@/lib/private-mode";

export function MediaCacheWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) {
      return;
    }
    void detectPrivateMode().then((privateMode) => {
      if (privateMode) {
        return;
      }
      void navigator.serviceWorker.register("/imgbg-sw.js").catch(() => undefined);
    });
  }, []);
  return null;
}
