"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AudioRecorder, type AudioRecorderHandle } from "@/components/AudioRecorder";
import { PasswordInput } from "@/components/PasswordInput";
import { ErrorModal } from "@/components/ErrorModal";
import { LinkAddModal } from "@/components/LinkAddModal";
import { PasteCatchModal } from "@/components/PasteCatchModal";
import { ShareSuccessModal, type ShareResult } from "@/components/ShareSuccessModal";
import { UploadProgressModal } from "@/components/UploadProgressModal";
import { clipboardDenied, filesFromClipboard, filesFromClipboardApi } from "@/lib/clipboard-files";
import { parseHttpUrls } from "@/lib/http-urls";
import { fileLimit, formatMb, ttlOptionsFor } from "@/lib/quota";
import { normalizeHttpUrl, readSeenLinks, rememberSeenLinks } from "@/lib/seen-links";
import { shouldUseOriginPut } from "@/lib/private-mode";
import { MEDIA_CACHE_CONTROL, mimeFromFileName, type MediaKind } from "@/lib/site";
import { posterFromVideoFile } from "@/lib/video-poster";

const ACCEPT: Record<MediaKind, string> = {
  image: "image/*,image/jpeg,image/png,image/webp,image/gif",
  video: "video/mp4,video/webm,video/*",
  audio: "audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/webm,audio/mp4,audio/aac,audio/x-m4a,audio/flac,.mp3,.wav,.ogg,.m4a,.aac,.flac,.webm",
};

const MAX_FILES = 400;
const TTL_STORE = "imgbg-ttl";
const PROXY_CHUNK = 3 * 1024 * 1024;
const PROXY_PARALLEL = 3;
const R2_STALL_MS = 2500;

function defaultTtl(kind: MediaKind) {
  return kind === "image" ? "1mo" : "1d";
}

function ttlAllowed(kind: MediaKind, key: string, member: boolean) {
  if (key === "forever") {
    return member && kind === "image";
  }
  return ttlOptionsFor(kind).some((option) => option.key === key);
}

function readSavedTtl(kind: MediaKind, member: boolean) {
  if (!member) {
    return defaultTtl(kind);
  }
  try {
    const saved = localStorage.getItem(`${TTL_STORE}:${kind}`);
    if (saved && ttlAllowed(kind, saved, member)) {
      return saved;
    }
  } catch {
    /* ignore */
  }
  return defaultTtl(kind);
}

function writeSavedTtl(kind: MediaKind, key: string, member: boolean) {
  if (!member || !ttlAllowed(kind, key, member)) {
    return;
  }
  try {
    localStorage.setItem(`${TTL_STORE}:${kind}`, key);
  } catch {
    /* ignore */
  }
}

type QueueItem = {
  id: string;
  file: File;
  preview: string;
  sourceUrl?: string;
};

type UploadJson = {
  kod?: string;
  error?: string;
  code?: string;
  status?: number;
  permanent?: boolean;
  ttlLabel?: string;
  protected?: boolean;
  deleteToken?: string;
  existing?: boolean;
  putUrl?: string;
  thumbPutUrl?: string;
  thumbR2Key?: string;
  r2Key?: string;
  putToken?: string;
  mime?: string;
};

type OriginPut = {
  kod: string;
  r2Key: string;
  putToken: string;
};

function htmlHint(status: number, text: string) {
  const title = text.match(/<title>([^<]+)<\/title>/i)?.[1]?.replace(/\s+/g, " ").trim();
  const fn = text.match(/\b(FUNCTION_[A-Z0-9_]+|EDGE_FUNCTION_[A-Z0-9_]+|NO_RESPONSE_FROM_FUNCTION)\b/)?.[1];
  const digest = text.match(/\bDIGEST:?\s*([a-z0-9]+)/i)?.[1];
  const plain = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
  return [`HTTP ${status}`, fn, digest, title || plain].filter(Boolean).join(" · ");
}

function failMessage(cause: unknown, step?: string) {
  const parts: string[] = [];
  if (step) {
    parts.push(step);
  }
  if (cause && typeof cause === "object") {
    const row = cause as UploadJson;
    if (typeof row.status === "number") {
      parts.push(`HTTP ${row.status}`);
    }
    if (typeof row.code === "string" && row.code !== step) {
      parts.push(row.code);
    }
    if (typeof row.error === "string" && row.error) {
      parts.push(row.error);
    }
  } else if (cause instanceof Error && cause.message) {
    parts.push(cause.message);
  }
  if (parts.length <= (step ? 1 : 0)) {
    parts.push("yüklenemedi");
  }
  return parts.join(" · ");
}

async function readJson<T extends UploadJson>(response: Response, step: string) {
  const text = await response.text();
  let payload: T;
  try {
    payload = JSON.parse(text) as T;
  } catch {
    throw { error: htmlHint(response.status, text), code: step, status: response.status };
  }
  if (!response.ok) {
    throw {
      error: payload.error || htmlHint(response.status, text),
      code: payload.code || step,
      status: payload.status || response.status,
    };
  }
  return payload;
}

function isRateLimited(cause: unknown) {
  if (!cause || typeof cause !== "object") {
    return false;
  }
  const record = cause as { status?: number; code?: string; error?: string };
  return record.status === 429 || record.code === "RATE" || String(record.error ?? "").includes("429");
}

async function postUpload<T extends UploadJson>(body: object, step: string) {
  let last: unknown;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      return await readJson<T>(
        await fetch("/api/upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }),
        step,
      );
    } catch (cause) {
      last = cause;
      if (!isRateLimited(cause) || attempt === 7) {
        throw cause;
      }
      await new Promise((resolve) => setTimeout(resolve, 2000 * 2 ** attempt));
    }
  }
  throw last;
}

function putWithXhr(
  url: string,
  file: Blob,
  contentType: string,
  onProgress: (loaded: number, total: number) => void,
  assignXhr: (xhr: XMLHttpRequest | null) => void,
  opts?: { stallMs?: number; method?: string; failCode?: string },
) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    assignXhr(xhr);
    let progressed = false;
    let stalled = false;
    let stallTimer: number | null = null;
    xhr.open(opts?.method ?? "PUT", url);
    xhr.setRequestHeader("Content-Type", contentType || "application/octet-stream");
    if (opts?.method !== "POST") {
      xhr.setRequestHeader("Cache-Control", MEDIA_CACHE_CONTROL);
    }
    if (opts?.stallMs) {
      stallTimer = window.setTimeout(() => {
        if (!progressed) {
          stalled = true;
          xhr.abort();
        }
      }, opts.stallMs);
    }
    xhr.upload.onprogress = (event) => {
      if (event.loaded > 0) {
        progressed = true;
        if (stallTimer != null) {
          window.clearTimeout(stallTimer);
          stallTimer = null;
        }
      }
      if (event.lengthComputable) {
        onProgress(event.loaded, event.total);
      }
    };
    xhr.onload = () => {
      if (stallTimer != null) {
        window.clearTimeout(stallTimer);
      }
      assignXhr(null);
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      const hint = (xhr.responseText || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 120);
      reject({
        error: hint || "Yükleme başarısız.",
        code: opts?.failCode ?? "R2_PUT",
        status: xhr.status,
      });
    };
    xhr.onerror = () => {
      if (stallTimer != null) {
        window.clearTimeout(stallTimer);
      }
      assignXhr(null);
      reject({
        error: opts?.method === "POST" ? "Sunucu yüklemesi reddedildi." : "R2 bağlantısı reddedildi (CORS).",
        code: opts?.failCode ?? "R2_CORS",
        status: 0,
      });
    };
    xhr.onabort = () => {
      if (stallTimer != null) {
        window.clearTimeout(stallTimer);
      }
      assignXhr(null);
      if (stalled) {
        reject({ error: "R2 yanıt vermedi.", code: "R2_STALL", status: 0 });
        return;
      }
      reject({ error: "abort" });
    };
    xhr.send(file);
  });
}

function isUserAbort(cause: unknown) {
  return Boolean(cause && typeof cause === "object" && "error" in cause && cause.error === "abort");
}

function isR2Blocked(cause: unknown) {
  if (!cause || typeof cause !== "object") {
    return false;
  }
  const row = cause as UploadJson;
  if (row.code === "R2_CORS" || row.code === "R2_STALL") {
    return true;
  }
  if (row.status === 0) {
    return true;
  }
  return row.code === "R2_PUT" && (row.status === 403 || row.status === 451 || row.status === 502 || row.status === 503);
}

function originPutUrl(proxy: OriginPut, index: number, count: number) {
  const query = new URLSearchParams({
    kod: proxy.kod,
    key: proxy.r2Key,
    token: proxy.putToken,
    index: String(index),
    count: String(count),
  });
  return `/api/upload/bin?${query}`;
}

function groupedXhr(assignXhr: (xhr: XMLHttpRequest | null) => void) {
  const live = new Set<XMLHttpRequest>();
  const handle = {
    abort() {
      for (const xhr of [...live]) {
        xhr.abort();
      }
    },
  } as XMLHttpRequest;
  return (xhr: XMLHttpRequest | null) => {
    if (xhr) {
      live.add(xhr);
      assignXhr(handle);
      return;
    }
    for (const item of [...live]) {
      if (item.readyState === XMLHttpRequest.DONE) {
        live.delete(item);
      }
    }
    assignXhr(live.size > 0 ? handle : null);
  };
}

async function putViaOrigin(
  proxy: OriginPut,
  file: Blob,
  contentType: string,
  onProgress: (loaded: number, total: number) => void,
  assignXhr: (xhr: XMLHttpRequest | null) => void,
) {
  const count = Math.max(1, Math.ceil(file.size / PROXY_CHUNK));
  const loaded = Array.from({ length: count }, () => 0);
  const report = () => onProgress(loaded.reduce((sum, value) => sum + value, 0), file.size);
  const gate = groupedXhr(assignXhr);
  const sendPart = (index: number) => {
    const part = file.slice(index * PROXY_CHUNK, Math.min(file.size, (index + 1) * PROXY_CHUNK));
    return putWithXhr(
      originPutUrl(proxy, index, count),
      part,
      contentType,
      (value) => {
        loaded[index] = value;
        report();
      },
      gate,
      { method: "POST", failCode: "PROXY_PUT" },
    ).then(() => {
      loaded[index] = part.size;
      report();
    });
  };
  if (count === 1) {
    await sendPart(0);
    return;
  }
  const bodyCount = count - 1;
  let next = 0;
  const workers = Math.min(PROXY_PARALLEL, bodyCount);
  async function worker() {
    while (next < bodyCount) {
      const index = next;
      next += 1;
      await sendPart(index);
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()));
  await sendPart(count - 1);
}

async function putObject(
  putUrl: string | undefined,
  file: Blob,
  contentType: string,
  onProgress: (loaded: number, total: number) => void,
  assignXhr: (xhr: XMLHttpRequest | null) => void,
  proxy: OriginPut | null,
  preferOrigin: { current: boolean },
) {
  if (putUrl && !preferOrigin.current) {
    try {
      await putWithXhr(putUrl, file, contentType, onProgress, assignXhr, { stallMs: R2_STALL_MS });
      return;
    } catch (cause) {
      if (isUserAbort(cause) || !isR2Blocked(cause)) {
        throw cause;
      }
      preferOrigin.current = true;
    }
  }
  if (!proxy) {
    throw { error: "R2 bağlantısı reddedildi (CORS).", code: "R2_CORS", status: 0 };
  }
  await putViaOrigin(proxy, file, contentType, onProgress, assignXhr);
}

function formatSize(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(2)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function UploadPanel({
  member,
  admin = false,
  initialKind = "image",
}: {
  member: boolean;
  admin?: boolean;
  initialKind?: MediaKind;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<AudioRecorderHandle | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const originPutRef = useRef(false);
  const privatePutRef = useRef(false);
  const actionRef = useRef<"pause" | "cancel" | null>(null);
  const resumeRef = useRef<(() => void) | null>(null);
  const fetchActionRef = useRef<"pause" | "cancel" | null>(null);
  const fetchResumeRef = useRef<(() => void) | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const [kind, setKind] = useState<MediaKind>(initialKind);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [ttl, setTtl] = useState(defaultTtl(initialKind));
  const [protect, setProtect] = useState(false);
  const [viewOnce, setViewOnce] = useState(false);
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [paused, setPaused] = useState(false);
  const [loadedBytes, setLoadedBytes] = useState(0);
  const [batchTotal, setBatchTotal] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<ShareResult[]>([]);
  const [expiresNote, setExpiresNote] = useState("");
  const [galleryHint, setGalleryHint] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [fetchingUrl, setFetchingUrl] = useState(false);
  const [fetchingNote, setFetchingNote] = useState("");
  const [fetchingPaused, setFetchingPaused] = useState(false);
  const [recording, setRecording] = useState(false);
  const [pastePadOpen, setPastePadOpen] = useState(false);
  const [pasting, setPasting] = useState(false);

  const isImage = kind === "image";
  const totalBytes = items.reduce((sum, item) => sum + item.file.size, 0);

  useEffect(() => {
    void shouldUseOriginPut().then((originOnly) => {
      privatePutRef.current = originOnly;
      if (originOnly) {
        originPutRef.current = true;
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      items.forEach((item) => URL.revokeObjectURL(item.preview));
    };
    // only on unmount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setTtl(readSavedTtl(initialKind, member));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member]);

  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      if (pending || fetchingUrl || kind === "audio" || linkOpen || pastePadOpen) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true]")) {
        return;
      }
      const files = filesFromClipboard(event.clipboardData);
      const text = event.clipboardData?.getData("text") ?? "";
      if (!files.length && !parseHttpUrls(text).length) {
        return;
      }
      event.preventDefault();
      void consumeClipboard(files, text, false);
    }

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  function revokeAll(list: QueueItem[]) {
    list.forEach((item) => URL.revokeObjectURL(item.preview));
  }

  function openUploadPrompt() {
    if (pending) {
      return;
    }
    if (kind === "audio") {
      if (!recording) {
        void audioRef.current?.start();
      }
      return;
    }
    inputRef.current?.click();
  }

  function pickKind(next: MediaKind) {
    if (kind === next) {
      openUploadPrompt();
      return;
    }
    revokeAll(items);
    setKind(next);
    setItems([]);
    setLinkOpen(false);
    setRecording(false);
    setError("");
    setTtl(readSavedTtl(next, member));
  }

  function withMime(file: File) {
    if (file.type) {
      return file;
    }
    const mime = mimeFromFileName(file.name) || (kind === "image" ? "image/jpeg" : "");
    if (!mime) {
      return file;
    }
    return new File([file], file.name, { type: mime, lastModified: file.lastModified });
  }

  function addFiles(list: FileList | File[], sourceUrl?: string) {
    const limit = fileLimit(member, kind, admin);
    const picked = Array.from(list);
    if (picked.some((file) => file.size < 1)) {
      setError("Dosya okunamadı. Gizli sekmede galeri izni kapalı olabilir; normal sekmede dene.");
      return;
    }
    const incoming = picked.filter((file) => {
      const type = file.type;
      const name = file.name;
      if (kind === "image") {
        return type.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(name) || !type;
      }
      if (kind === "video") {
        return type.startsWith("video/") || /\.(mp4|webm|mov)$/i.test(name);
      }
      return type.startsWith("audio/") || /\.(mp3|wav|ogg|oga|m4a|aac|flac|webm)$/i.test(name);
    }).map(withMime);
    if (incoming.length === 0 && picked.length > 0) {
      setError("Bu dosya türü uygun değil. JPEG veya PNG dene.");
      return;
    }
    if (Number.isFinite(limit) && incoming.some((file) => file.size > limit)) {
      setError(`Dosya boyutunuz çok büyük. İzin verilen ${formatMb(limit)}MB`);
      return;
    }
    setItems((current) => {
      if (kind === "video") {
        const file = incoming[0];
        if (!file) {
          return current;
        }
        revokeAll(current);
        return [
          {
            id: `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
            file,
            preview: URL.createObjectURL(file),
            sourceUrl,
          },
        ];
      }
      const room = MAX_FILES - current.length;
      const queuedNames = new Set(current.map((item) => item.file.name.toLowerCase()));
      const next = incoming
        .filter((file) => !queuedNames.has(file.name.toLowerCase()))
        .slice(0, room)
        .map((file) => ({
          id: `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
          file,
          preview: URL.createObjectURL(file),
          sourceUrl,
        }));
      return [...current, ...next];
    });
    setError("");
  }

  function removeQueued(id: string) {
    setItems((current) => {
      const found = current.find((item) => item.id === id);
      if (found) {
        URL.revokeObjectURL(found.preview);
      }
      return current.filter((item) => item.id !== id);
    });
  }

  function clearQueued() {
    revokeAll(items);
    setItems([]);
  }

  async function addFromUrls(urls: string[]) {
    if (kind === "audio") {
      return "Bu sekmede bağlantı eklenmez.";
    }
    const unique = [...new Set(urls.map((url) => normalizeHttpUrl(url)).filter(Boolean))];
    if (unique.length === 0) {
      return "Bir bağlantı yapıştır.";
    }
    const seen = readSeenLinks();
    for (const item of items) {
      if (item.sourceUrl) {
        seen.add(normalizeHttpUrl(item.sourceUrl));
      }
      seen.add(item.file.name.toLowerCase());
    }
    const fresh = unique.filter((url) => !seen.has(url));
    const known = unique.length - fresh.length;
    const room = kind === "video" ? 1 : MAX_FILES - items.length;
    if (room <= 0) {
      return `En fazla ${kind === "video" ? 1 : MAX_FILES} dosya ekleyebilirsin.`;
    }
    if (fresh.length === 0) {
      rememberSeenLinks(unique);
      return known > 0 ? "Bu bağlantılar zaten ekli." : "Bir bağlantı yapıştır.";
    }
    const queued = fresh.slice(0, room);
    const capped = fresh.length - queued.length;
    setFetchingUrl(true);
    setFetchingPaused(false);
    fetchActionRef.current = null;
    const failed: string[] = [];
    const remembered: string[] = [];
    const queuedNames = new Set(items.map((item) => item.file.name.toLowerCase()));
    let added = 0;
    let skippedExisting = known;
    try {
      for (let index = 0; index < queued.length; index += 1) {
        if (fetchActionRef.current === "cancel") {
          break;
        }
        if (fetchActionRef.current === "pause") {
          await new Promise<void>((resolve) => {
            fetchResumeRef.current = resolve;
          });
          index -= 1;
          continue;
        }
        const next = queued[index];
        setFetchingNote(`${index + 1}/${queued.length}`);
        const abort = new AbortController();
        fetchAbortRef.current = abort;
        try {
          const response = await fetch("/api/fetch-url", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: next, kind }),
            signal: abort.signal,
          });
          const jsonType = response.headers.get("content-type") ?? "";
          if (jsonType.includes("application/json")) {
            const json = (await response.json().catch(() => null)) as {
              error?: string;
              skipped?: boolean;
            } | null;
            if (!response.ok) {
              failed.push(`${next} — ${json?.error ?? "alınamadı"}`);
              continue;
            }
            if (json?.skipped) {
              remembered.push(next);
              skippedExisting += 1;
              continue;
            }
            failed.push(`${next} — alınamadı`);
            continue;
          }
          if (!response.ok) {
            const json = (await response.json().catch(() => null)) as { error?: string } | null;
            failed.push(`${next} — ${json?.error ?? "alınamadı"}`);
            continue;
          }
          const blob = await response.blob();
          const rawName = response.headers.get("X-File-Name");
          const name = rawName ? decodeURIComponent(rawName) : "link";
          if (queuedNames.has(name.toLowerCase())) {
            remembered.push(next);
            skippedExisting += 1;
            continue;
          }
          const file = new File([blob], name, { type: blob.type || "image/jpeg" });
          queuedNames.add(name.toLowerCase());
          addFiles([file], next);
          remembered.push(next);
          added += 1;
        } catch (cause) {
          if (fetchActionRef.current === "cancel" || (cause instanceof DOMException && cause.name === "AbortError")) {
            break;
          }
          failed.push(`${next} — alınamadı`);
        } finally {
          fetchAbortRef.current = null;
        }
      }
    } finally {
      rememberSeenLinks(remembered);
      setFetchingUrl(false);
      setFetchingNote("");
      setFetchingPaused(false);
      fetchActionRef.current = null;
      fetchResumeRef.current = null;
    }
    if (failed.length === 0 && capped === 0 && (added > 0 || skippedExisting === unique.length)) {
      return added === 0 && skippedExisting > 0 ? "Bu bağlantılar zaten ekli." : null;
    }
    const parts: string[] = [];
    if (added > 0) {
      parts.push(`${added} görsel eklendi.`);
    }
    if (skippedExisting > 0) {
      parts.push(`${skippedExisting} bağlantı zaten ekli, atlandı.`);
    }
    if (capped > 0) {
      parts.push(`En fazla ${MAX_FILES} dosya; ${capped} bağlantı atlandı.`);
    }
    if (failed.length > 0) {
      parts.push(failed.join("\n"));
    }
    return parts.join(" ");
  }

  async function consumeClipboard(files: File[], text: string, fromButton: boolean) {
    const matching = files.filter((file) =>
      kind === "image" ? file.type.startsWith("image/") : file.type.startsWith("video/"),
    );
    if (matching.length) {
      addFiles(matching);
      setPastePadOpen(false);
      return true;
    }
    if (files.length) {
      setError(
        kind === "image"
          ? "Yapıştırılan dosya bir resim değil. Video ise Video yükle sekmesini kullan."
          : "Yapıştırılan dosya bir video değil. Resim ise Resim yükle sekmesini kullan.",
      );
      return true;
    }
    const urls = parseHttpUrls(text);
    if (!urls.length) {
      if (fromButton && pastePadOpen) {
        setError("Panoda resim veya bağlantı yok. Önce kopyalayıp bu kutuya uzun basarak yapıştırın.");
      }
      return false;
    }
    const message = await addFromUrls(urls);
    if (message && !message.includes("zaten ekli")) {
      setError(message);
    }
    setPastePadOpen(false);
    return true;
  }

  async function pasteFromDevice() {
    if (pending || fetchingUrl || kind === "audio") {
      return;
    }
    setError("");
    setPasting(true);
    try {
      const { files, text } = await filesFromClipboardApi();
      const handled = await consumeClipboard(files, text, true);
      if (!handled) {
        setPastePadOpen(true);
      }
    } catch (cause) {
      if (clipboardDenied(cause)) {
        setPastePadOpen(true);
        return;
      }
      setPastePadOpen(true);
    } finally {
      setPasting(false);
    }
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (kind === "audio") {
      if (recording) {
        audioRef.current?.stop();
        return;
      }
      if (items.length === 0) {
        await audioRef.current?.start();
        return;
      }
    }
    if (items.length === 0) {
      openUploadPrompt();
      return;
    }
    if (protect && password.trim().length < 4) {
      setError("Şifre en az 4 karakter olmalı.");
      return;
    }
    setError("");
    setPending(true);
    setPaused(false);
    actionRef.current = null;
    originPutRef.current = privatePutRef.current;
    const queue = [...items];
    const batch = queue.reduce((sum, item) => sum + item.file.size, 0);
    setBatchTotal(batch);
    setLoadedBytes(0);
    const uploaded: ShareResult[] = [];
    const failures: string[] = [];
    let note = "";
    let reused = false;
    let doneBytes = 0;

    let index = 0;
    while (index < queue.length) {
      if (actionRef.current === "cancel") {
        break;
      }
      if (actionRef.current === "pause") {
        await new Promise<void>((resolve) => {
          resumeRef.current = resolve;
        });
        actionRef.current = null;
        continue;
      }
      const item = queue[index];
      try {
        const prepared = await postUpload<UploadJson>(
          {
            kind,
            ttl,
            name: item.file.name,
            size: item.file.size,
            mime: item.file.type,
          },
          "PREPARE",
        );

        if (prepared.existing && prepared.kod && prepared.deleteToken) {
          reused = true;
          note = prepared.ttlLabel || note;
          uploaded.push({
            kod: prepared.kod,
            url: `${window.location.origin}/${prepared.kod}`,
            preview: item.preview,
            kind,
            name: item.file.name,
            deleteToken: prepared.deleteToken,
          });
          doneBytes += item.file.size;
          setLoadedBytes(doneBytes);
          index += 1;
          continue;
        }

        if (!prepared.kod || (!prepared.putUrl && !prepared.putToken)) {
          throw { error: prepared.error ?? "yüklenemedi" };
        }

        const mime = prepared.mime || item.file.type || "application/octet-stream";
        const proxy =
          prepared.putToken && prepared.r2Key
            ? { kod: prepared.kod, r2Key: prepared.r2Key, putToken: prepared.putToken }
            : null;
        if (kind === "video" && (prepared.thumbPutUrl || prepared.thumbR2Key)) {
          const poster = await posterFromVideoFile(item.file).catch(() => null);
          if (poster) {
            const thumbProxy =
              proxy && prepared.thumbR2Key ? { ...proxy, r2Key: prepared.thumbR2Key } : null;
            await putObject(
              prepared.thumbPutUrl,
              new File([poster], "thumb.webp", { type: "image/webp" }),
              "image/webp",
              () => undefined,
              () => undefined,
              thumbProxy,
              originPutRef,
            ).catch(() => undefined);
          }
        }
        await putObject(
          prepared.putUrl,
          item.file,
          mime,
          (loaded, total) => {
            const ratio = total > 0 ? loaded / total : 0;
            setLoadedBytes(doneBytes + item.file.size * ratio);
          },
          (xhr) => {
            xhrRef.current = xhr;
          },
          proxy,
          originPutRef,
        );

        const json = await postUpload<UploadJson>(
          {
            step: "complete",
            kod: prepared.kod,
            kind,
            ttl,
            password: protect ? password.trim() : "",
            viewOnce,
            name: item.file.name,
            mime,
          },
          "COMPLETE",
        );

        if (!json.kod || !json.deleteToken) {
          failures.push(`${item.file.name}: ${json.error ?? "yüklenemedi"}`);
          index += 1;
          continue;
        }
        note = [
          json.permanent ? "Bu paylaşımlar kalıcı." : json.ttlLabel,
          json.protected ? "Şifre korumalı." : "",
          viewOnce ? "Tek kullanımlık; WhatsApp önizlemesi resmi açmaz." : "",
        ]
          .filter(Boolean)
          .join(" ");
        uploaded.push({
          kod: json.kod,
          url: `${window.location.origin}/${json.kod}`,
          preview: item.preview,
          kind,
          name: item.file.name,
          deleteToken: json.deleteToken,
        });
        doneBytes += item.file.size;
        setLoadedBytes(doneBytes);
        index += 1;
      } catch (cause) {
        if (cause && typeof cause === "object" && "error" in cause && cause.error === "abort") {
          if (actionRef.current === "cancel") {
            break;
          }
          continue;
        }
        failures.push(`${item.file.name}: ${failMessage(cause)}`);
        index += 1;
      }
    }

    setPending(false);
    setPaused(false);
    setPassword("");
    setProtect(false);
    setViewOnce(false);
    setItems([]);
    if (uploaded.length > 0) {
      setResults(uploaded);
      setExpiresNote(note);
      setGalleryHint(reused);
      setModalOpen(true);
    } else if (actionRef.current === "cancel") {
      setError("");
    }
    if (failures.length > 0 && actionRef.current !== "cancel") {
      const sizeError = failures.find((item) => item.includes("çok büyük"));
      setError(
        sizeError
          ? `Dosya boyutunuz çok büyük. İzin verilen ${formatMb(fileLimit(member, kind))}MB`
          : failures.join("\n"),
      );
    }
    actionRef.current = null;
  }

  return (
    <form
      id="yukle"
      onSubmit={onSubmit}
      className="@container overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-800"
    >
      <div className="grid grid-cols-3 gap-2 p-4 sm:gap-3 sm:p-5">
        {(
          [
            {
              key: "image" as const,
              label: "Resim yükle",
              on: "bg-violet-600 text-white shadow-md shadow-violet-200 dark:shadow-none",
              off: "bg-violet-100 text-violet-700 hover:bg-violet-200 dark:bg-violet-950/50 dark:text-violet-200 dark:hover:bg-violet-900/60",
            },
            {
              key: "video" as const,
              label: "Video yükle",
              on: "bg-fuchsia-600 text-white shadow-md shadow-fuchsia-200 dark:shadow-none",
              off: "bg-fuchsia-100 text-fuchsia-700 hover:bg-fuchsia-200 dark:bg-fuchsia-950/50 dark:text-fuchsia-200 dark:hover:bg-fuchsia-900/60",
            },
            {
              key: "audio" as const,
              label: "Ses kaydet",
              on: "bg-rose-600 text-white shadow-md shadow-rose-200 dark:shadow-none",
              off: "bg-rose-100 text-rose-700 hover:bg-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:hover:bg-rose-900/60",
            },
          ]
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => pickKind(tab.key)}
            className={`min-h-12 rounded-xl px-2 text-sm font-semibold sm:min-h-14 sm:text-base ${
              kind === tab.key ? tab.on : tab.off
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        {kind !== "audio" ? (
          <>
            <input
              ref={inputRef}
              type="file"
              multiple={kind === "image"}
              accept={ACCEPT[kind]}
              className="sr-only"
              onChange={(event) => {
                if (event.target.files) {
                  addFiles(event.target.files);
                }
                event.target.value = "";
              }}
            />

            {kind === "image" || items.length === 0 ? (
            <div
              role="button"
              tabIndex={0}
              onClick={() => inputRef.current?.click()}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  inputRef.current?.click();
                }
              }}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                addFiles(event.dataTransfer.files);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 text-center ${
                items.length === 0 ? "min-h-52 py-10 sm:min-h-64" : "min-h-24 py-6"
              } ${
                dragging
                  ? "border-violet-500 bg-violet-50 dark:bg-violet-950/40"
                  : "border-violet-200 bg-violet-50/70 dark:border-slate-700 dark:bg-slate-800/60"
              }`}
            >
              {items.length === 0 ? (
                <>
                  <svg viewBox="0 0 64 64" className="h-16 w-16 text-violet-500" fill="none">
                    <path
                      d="M20 38c-7 0-12-5-12-12 0-6 4-11 10-12 2-7 8-12 16-12 9 0 16 7 16 16h2c6 0 10 5 10 10s-4 10-10 10H20Z"
                      stroke="currentColor"
                      strokeWidth="3"
                    />
                    <path d="M32 28v18M32 28l-7 7M32 28l7 7" stroke="#f59e0b" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                  <p className="mt-4 text-lg font-semibold text-slate-800 dark:text-white">
                    {kind === "image" ? "Resim yükle" : "Video yükle"}
                  </p>
                  <p className="mt-1 text-sm text-slate-500">
                    <span className="sm:hidden">
                      {kind === "image" || admin
                        ? "seç veya Yapıştır düğmesine dokun"
                        : `seç veya Yapıştır · en fazla ${formatMb(fileLimit(member, "video"))} MB`}
                    </span>
                    <span className="hidden sm:inline">
                      {kind === "image"
                        ? "seç, sürükle veya yapıştır"
                        : admin
                          ? "tek video · seç veya yapıştır"
                          : `tek video, en fazla ${formatMb(fileLimit(member, "video"))} MB`}
                    </span>
                  </p>
                </>
              ) : (
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">+ Daha fazla resim ekleyin</p>
              )}
            </div>
            ) : null}
          </>
        ) : (
          <AudioRecorder
            ref={audioRef}
            disabled={pending}
            onRecorded={(file) => addFiles([file])}
            onError={setError}
            onRecordingChange={setRecording}
          />
        )}

        {kind !== "audio" ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={pending || fetchingUrl || pasting}
              onClick={() => void pasteFromDevice()}
              className={`inline-flex min-h-11 w-full items-center justify-center rounded-xl border px-4 text-sm font-medium disabled:opacity-60 ${
                isImage
                  ? "border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300 dark:hover:bg-violet-950/70"
                  : "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 hover:bg-fuchsia-100 dark:border-fuchsia-800 dark:bg-fuchsia-950/40 dark:text-fuchsia-300 dark:hover:bg-fuchsia-950/70"
              }`}
            >
              {pasting ? "Yapıştırılıyor…" : "Yapıştır"}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => setLinkOpen(true)}
              className={`inline-flex min-h-11 w-full items-center justify-center rounded-xl border px-4 text-sm font-medium disabled:opacity-60 ${
                isImage
                  ? "border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950/40 dark:text-violet-300 dark:hover:bg-violet-950/70"
                  : "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 hover:bg-fuchsia-100 dark:border-fuchsia-800 dark:bg-fuchsia-950/40 dark:text-fuchsia-300 dark:hover:bg-fuchsia-950/70"
              }`}
            >
              Linkten ekle
            </button>
          </div>
        ) : null}

        {items.length > 0 ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={clearQueued}
                className="inline-flex min-h-10 items-center rounded-full border border-slate-200 px-3 text-sm text-slate-600 hover:bg-slate-50 dark:border-slate-700"
              >
                Seçimi temizle
              </button>
              <p className="text-sm text-slate-500">
                {items.length}/{MAX_FILES} · {formatSize(totalBytes)}
              </p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center gap-3 rounded-2xl bg-violet-50/80 p-2 dark:bg-slate-800"
                >
                  {kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.preview} alt="" className="h-14 w-14 rounded-xl object-cover" />
                  ) : kind === "video" ? (
                    <video src={item.preview} className="h-14 w-14 rounded-xl object-cover" muted />
                  ) : (
                    <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-violet-100 text-violet-700 dark:bg-slate-900 dark:text-violet-300">
                      ♪
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.file.name}</p>
                    <p className="text-xs text-slate-500">{formatSize(item.file.size)}</p>
                  </div>
                  <button
                    type="button"
                    aria-label="Kuyruktan çıkar"
                    onClick={() => removeQueued(item.id)}
                    className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-full bg-white text-slate-500 hover:text-red-600 dark:bg-slate-900"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={pending}
          className="inline-flex min-h-14 w-full items-center justify-center rounded-2xl bg-gradient-to-r from-violet-600 to-fuchsia-500 text-base font-semibold text-white shadow-lg shadow-violet-200 hover:from-violet-500 hover:to-fuchsia-400 disabled:opacity-60 dark:shadow-none"
        >
          {pending
            ? "Yükleniyor..."
            : kind === "audio"
              ? recording
                ? "Kaydı durdur"
                : items.length === 0
                  ? "Ses kaydet"
                  : "Kaydı paylaş"
              : kind === "image"
                ? items.length > 1
                  ? "Resimleri yükle"
                  : "Resim yükle"
                : items.length > 1
                  ? "Videoları yükle"
                  : "Video yükle"}
        </button>

        <div className="grid grid-cols-1 gap-4 @min-[36rem]:grid-cols-2">
          <label className="rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-900 dark:bg-sky-950/35">
            <select
              value={ttl}
              onChange={(event) => {
                const next = event.target.value;
                setTtl(next);
                writeSavedTtl(kind, next, member);
              }}
              aria-label="Saklama süresi"
              className="w-full min-h-11 rounded-xl border border-sky-200 bg-white/80 px-3 text-sm dark:border-sky-800 dark:bg-slate-900/80"
            >
              {ttlOptionsFor(kind).map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
              {member && kind === "image" ? <option value="forever">Kalıcı (silinmesin)</option> : null}
            </select>
            {kind !== "image" ? (
              <p className="mt-2 text-xs text-slate-500">Video ve ses en fazla 24 saat sonra yayından kalkar.</p>
            ) : !member ? (
              <p className="mt-2 text-xs text-slate-500">
                Hiç silinmesin istersen{" "}
                <Link href="/kayit" className="text-violet-600">
                  üye ol
                </Link>
                .
              </p>
            ) : null}
          </label>
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-900 dark:bg-rose-950/35">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-200">Tek kullanımlık</span>
              <button
                type="button"
                role="switch"
                aria-checked={viewOnce}
                onClick={() => setViewOnce((value) => !value)}
                className={`relative h-7 w-12 rounded-full transition ${
                  viewOnce ? "bg-rose-600" : "bg-slate-300 dark:bg-slate-600"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-6 w-6 rounded-full bg-white transition ${
                    viewOnce ? "left-5" : "left-0.5"
                  }`}
                />
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Alıcı bir kez görüntüler.
            </p>
          </div>
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950/35">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-200">Şifre koruması</span>
              <button
                type="button"
                role="switch"
                aria-checked={protect}
                onClick={() => setProtect((value) => !value)}
                className={`relative h-7 w-12 rounded-full transition ${
                  protect ? "bg-violet-600" : "bg-slate-300 dark:bg-slate-600"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-6 w-6 rounded-full bg-white transition ${
                    protect ? "left-5" : "left-0.5"
                  }`}
                />
              </button>
            </div>
            {protect ? (
              <div className="mt-3">
                <PasswordInput
                  minLength={4}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Paylaşım şifresi"
                  className="w-full min-h-11 rounded-xl border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
            ) : null}
          </div>
        </div>
      </div>
      <UploadProgressModal
        open={pending}
        percent={batchTotal > 0 ? (loadedBytes / batchTotal) * 100 : 0}
        loaded={loadedBytes}
        total={batchTotal}
        paused={paused}
        onPause={() => {
          actionRef.current = "pause";
          setPaused(true);
          xhrRef.current?.abort();
        }}
        onResume={() => {
          setPaused(false);
          resumeRef.current?.();
          resumeRef.current = null;
        }}
        onCancel={() => {
          actionRef.current = "cancel";
          setPaused(false);
          resumeRef.current?.();
          resumeRef.current = null;
          xhrRef.current?.abort();
        }}
      />
      <PasteCatchModal
        open={pastePadOpen}
        kind={kind === "video" ? "video" : "image"}
        onClose={() => setPastePadOpen(false)}
        onClipboard={async (files, text) => {
          await consumeClipboard(files, text, true);
        }}
      />
      <LinkAddModal
        open={linkOpen}
        kind={kind === "video" ? "video" : "image"}
        pending={fetchingUrl}
        pendingNote={fetchingNote}
        paused={fetchingPaused}
        onPause={() => {
          fetchActionRef.current = "pause";
          setFetchingPaused(true);
        }}
        onResume={() => {
          fetchActionRef.current = null;
          setFetchingPaused(false);
          fetchResumeRef.current?.();
          fetchResumeRef.current = null;
        }}
        onCancelFetch={() => {
          fetchActionRef.current = "cancel";
          setFetchingPaused(false);
          fetchAbortRef.current?.abort();
          fetchResumeRef.current?.();
          fetchResumeRef.current = null;
        }}
        onClose={() => setLinkOpen(false)}
        onAdd={async (urls) => {
          const message = await addFromUrls(urls);
          if (message && !message.includes("zaten ekli")) {
            setError(message);
          }
          return null;
        }}
      />
      <ErrorModal message={error} onClose={() => setError("")} />
      <ShareSuccessModal
        open={modalOpen}
        items={results}
        note={expiresNote}
        galleryHref={galleryHint ? "/profil" : undefined}
        onDeleted={(kod) => {
          setResults((current) => {
            const found = current.find((item) => item.kod === kod);
            if (found) {
              URL.revokeObjectURL(found.preview);
            }
            return current.filter((item) => item.kod !== kod);
          });
        }}
        onClose={() => {
          setModalOpen(false);
          setGalleryHint(false);
          results.forEach((item) => URL.revokeObjectURL(item.preview));
          setResults([]);
        }}
      />
    </form>
  );
}
