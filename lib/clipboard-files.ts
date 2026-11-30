export function filesFromClipboard(data: DataTransfer | null) {
  if (!data) {
    return [] as File[];
  }
  const fromList = Array.from(data.files ?? []);
  if (fromList.length) {
    return fromList;
  }
  const fromItems: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file") {
      continue;
    }
    const file = item.getAsFile();
    if (file) {
      fromItems.push(file);
    }
  }
  return fromItems;
}

export function extensionForMime(type: string) {
  const subtype = type.split("/")[1]?.split("+")[0] || "bin";
  if (subtype === "jpeg") {
    return "jpg";
  }
  if (subtype === "svg+xml") {
    return "svg";
  }
  return subtype;
}

function withTimeout<T>(promise: Promise<T>, ms: number) {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("CLIPBOARD_TIMEOUT")), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (cause) => {
        window.clearTimeout(timer);
        reject(cause);
      },
    );
  });
}

export async function filesFromClipboardApi() {
  const files: File[] = [];
  let text = "";
  if (typeof navigator === "undefined" || !navigator.clipboard) {
    return { files, text };
  }
  if (navigator.clipboard.read) {
    const items = await withTimeout(navigator.clipboard.read(), 1500);
    let index = 0;
    for (const item of items) {
      for (const type of item.types) {
        if (type.startsWith("image/") || type.startsWith("video/")) {
          const blob = await item.getType(type);
          const mime = blob.type || type;
          index += 1;
          files.push(new File([blob], `yapistir-${index}.${extensionForMime(mime)}`, { type: mime }));
        } else if (type === "text/plain") {
          text += await (await item.getType(type)).text();
        }
      }
    }
    return { files, text };
  }
  if (navigator.clipboard.readText) {
    text = await navigator.clipboard.readText();
  }
  return { files, text };
}

export function clipboardDenied(cause: unknown) {
  if (!cause || typeof cause !== "object") {
    return false;
  }
  const name = "name" in cause ? String(cause.name) : "";
  return name === "NotAllowedError" || name === "NotFoundError" || name === "SecurityError";
}
