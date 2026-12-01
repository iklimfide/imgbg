export function detectPrivateMode(): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const request =
        (
          window as Window & {
            webkitRequestFileSystem?: (type: number, size: number, success: () => void, error: () => void) => void;
          }
        ).webkitRequestFileSystem ?? window.requestFileSystem;
      if (typeof request === "function") {
        request(
          typeof window.TEMPORARY === "number" ? window.TEMPORARY : 0,
          1,
          () => resolve(false),
          () => resolve(true),
        );
        return;
      }
    } catch {
      resolve(true);
      return;
    }
    try {
      const key = "__imgbg_p";
      window.localStorage.setItem(key, "1");
      window.localStorage.removeItem(key);
      resolve(false);
    } catch {
      resolve(true);
    }
  });
}
