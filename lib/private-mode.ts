type FsWindow = Window & {
  TEMPORARY?: number;
  requestFileSystem?: (type: number, size: number, success: () => void, error: () => void) => void;
  webkitRequestFileSystem?: (type: number, size: number, success: () => void, error: () => void) => void;
};

export function isMobileUpload() {
  if (typeof navigator === "undefined") {
    return false;
  }
  return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

export function detectPrivateMode(): Promise<boolean> {
  return new Promise((resolve) => {
    const finish = (value: boolean) => resolve(value);
    const win = window as FsWindow;

    try {
      const request = win.webkitRequestFileSystem ?? win.requestFileSystem;
      if (typeof request === "function") {
        request(typeof win.TEMPORARY === "number" ? win.TEMPORARY : 0, 1, () => finish(false), () => finish(true));
        return;
      }
    } catch {
      finish(true);
      return;
    }

    void (async () => {
      try {
        const estimate = await navigator.storage?.estimate();
        if (estimate?.quota && estimate.quota < 120 * 1024 * 1024) {
          finish(true);
          return;
        }
      } catch {
        /* yok */
      }
      try {
        const key = "__imgbg_p";
        window.localStorage.setItem(key, "1");
        window.localStorage.removeItem(key);
        finish(false);
      } catch {
        finish(true);
      }
    })();
  });
}

export async function shouldUseOriginPut() {
  if (isMobileUpload()) {
    return true;
  }
  return detectPrivateMode();
}
