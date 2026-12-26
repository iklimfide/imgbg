"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ConfirmModal } from "@/components/ConfirmModal";
import { GalleryBulkBar } from "@/components/GalleryBulkBar";
import { GalleryListTable, compareGalleryItems, type GallerySort } from "@/components/GalleryTile";
import { MediaEditPanel } from "@/components/MediaEditPanel";
import { MediaPreview } from "@/components/MediaPreview";
import { ModalCloseButton } from "@/components/ModalCloseButton";
import { TagChips } from "@/components/TagEditor";
import { geoField } from "@/lib/geo-label";
import { prefetchMedia } from "@/lib/media-cache";
import { cleanTags, matchesTagFilter, toggleTagFilter, uniqueTags, withoutTags } from "@/lib/tags";
import { nameColorClass } from "@/lib/username";

export type AdminPostCard = {
  id: string;
  userId: string | null;
  holders: { id: string; name: string }[];
  type: "image" | "video" | "audio";
  r2Key: string;
  mime: string;
  size: number;
  originalName: string | null;
  ownerName: string | null;
  passwordHash: string | null;
  deletedAt: string | null;
  hiddenAt?: string | null;
  expiresAt: string | null;
  views: number;
  createdAt: string;
  uploadIp: string | null;
  uploadCity: string | null;
  uploadCountry: string | null;
  pageUrl: string;
  src: string;
  thumbSrc: string;
  tags: string[];
};

const KIND_FILTERS = [
  { key: "all", label: "Tümü" },
  { key: "image", label: "Resimler" },
  { key: "video", label: "Videolar" },
  { key: "audio", label: "Sesler" },
] as const;

type KindFilter = (typeof KIND_FILTERS)[number]["key"];

const PAGE_SIZE = 80;

function statusOf(post: AdminPostCard) {
  if (post.deletedAt) {
    return { key: "removed" as const, label: "Galeriden çıktı" };
  }
  if (post.hiddenAt) {
    return { key: "hidden" as const, label: "Gizli" };
  }
  if (post.expiresAt && new Date(post.expiresAt).getTime() < Date.now()) {
    return { key: "hidden" as const, label: "Süresi doldu" };
  }
  return { key: "live" as const, label: "Yayında" };
}

function formatBytes(bytes: number) {
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) {
    return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  }
  return `${mb.toFixed(mb >= 10 ? 1 : 2).replace(".", ",")} MB`;
}

function sortPosts(posts: AdminPostCard[], sort: GallerySort) {
  return [...posts].sort((a, b) => compareGalleryItems(a, b, sort));
}

export function AdminGallery({ posts }: { posts: AdminPostCard[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<AdminPostCard | null>(null);
  const [filter, setFilter] = useState<"all" | "live" | "hidden" | "removed">("all");
  const [kind, setKind] = useState<KindFilter>("all");
  const [owner, setOwner] = useState("all");
  const [sort, setSort] = useState<GallerySort>({ key: "date", dir: "desc" });
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [tagOverrides, setTagOverrides] = useState<Record<string, string[]>>({});
  const [saveNote, setSaveNote] = useState<{ text: string; url?: string } | null>(null);
  const [ask, setAsk] = useState<{ message: string; run: () => Promise<void> } | null>(null);
  const [shown, setShown] = useState(Number.POSITIVE_INFINITY);
  const items = useMemo(
    () => posts.map((post) => (tagOverrides[post.id] ? { ...post, tags: tagOverrides[post.id] } : post)),
    [posts, tagOverrides],
  );

  const owners = useMemo(() => {
    const map = new Map<string, string>();
    for (const post of items) {
      const list = post.holders.length
        ? post.holders
        : [{ id: post.userId ?? "guest", name: post.ownerName?.trim() || (post.userId ? "Üye" : "Misafir") }];
      for (const holder of list) {
        if (!map.has(holder.id)) {
          map.set(holder.id, holder.name);
        }
      }
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "tr"));
  }, [items]);

  const filtered = useMemo(() => {
    const next = items.filter((post) => {
      if (kind !== "all" && post.type !== kind) {
        return false;
      }
      if (owner !== "all") {
        const ids = post.holders.length ? post.holders.map((holder) => holder.id) : [post.userId ?? "guest"];
        if (!ids.includes(owner)) {
          return false;
        }
      }
      if (!matchesTagFilter(post.tags, tagFilter)) {
        return false;
      }
      const status = statusOf(post).key;
      if (filter === "all") {
        return true;
      }
      return status === filter;
    });
    return sortPosts(next, sort);
  }, [items, filter, kind, owner, sort, tagFilter]);

  const allBytes = filtered.reduce((sum, post) => sum + post.size, 0);
  const tags = uniqueTags(items);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const allFiltered = filtered.length > 0 && filtered.every((post) => selectedSet.has(post.id));
  const selectedUrls = filtered.filter((post) => selectedSet.has(post.id)).map((post) => post.pageUrl);
  const tableRows = useMemo(
    () =>
      filtered.slice(0, shown).map((post) => ({
        ...post,
        owner:
          post.holders.length > 0
            ? post.holders.map((holder) => holder.name).join(", ")
            : post.ownerName && post.ownerName !== "—"
              ? post.ownerName
              : post.userId
                ? "Üye"
                : "Misafir",
      })),
    [filtered, shown],
  );
  const remaining = filtered.length - shown;
  const filteredRef = useRef(filtered);
  filteredRef.current = filtered;
  const toggleSelected = useCallback((id: string) => {
    setSelected((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }, []);
  const openSelected = useCallback((id: string) => {
    const post = filteredRef.current.find((item) => item.id === id) ?? null;
    if (post?.src) {
      prefetchMedia(post.src);
    }
    setOpen(post);
  }, []);

  useEffect(() => {
    setSelected([]);
    setShown(Number.POSITIVE_INFINITY);
  }, [filter, kind, owner, sort, tagFilter, posts.length]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(null);
      }
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  async function saveToGallery(kod: string) {
    setBusy(true);
    setSaveNote(null);
    try {
      const response = await fetch(`/api/posts/${kod}/save`, { method: "POST" });
      const json = (await response.json().catch(() => null)) as {
        error?: string;
        url?: string;
        already?: boolean;
      } | null;
      if (!response.ok || !json?.url) {
        setSaveNote({ text: json?.error ?? "Galerine eklenemedi." });
        return;
      }
      setSaveNote({
        text: json.already ? "Zaten galerinde" : "Galerine eklendi",
        url: json.url,
      });
    } catch {
      setSaveNote({ text: "Galerine eklenemedi." });
    } finally {
      setBusy(false);
    }
  }

  async function run(kod: string, action: "restore" | "hide" | "purge" | "remove") {
    setBusy(true);
    await fetch(`/api/admin/posts/${kod}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ownerId: owner }),
    });
    setBusy(false);
    if (open?.id === kod && action === "purge") {
      setOpen(null);
    }
    router.refresh();
  }

  async function patchOpen(body: Record<string, unknown>) {
    if (!open) {
      return;
    }
    if ("tags" in body) {
      const tags = cleanTags(body.tags);
      const kod = open.id;
      setTagOverrides((current) => ({ ...current, [kod]: tags }));
      setOpen((current) => (current ? { ...current, tags } : current));
      void fetch(`/api/posts/${kod}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tags }),
      }).then(() => router.refresh());
      return;
    }
    setBusy(true);
    setSaveNote(null);
    const response = await fetch(`/api/posts/${open.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await response.json().catch(() => null)) as {
      error?: string;
      tags?: string[];
      hidden?: boolean;
      originalName?: string | null;
      password?: boolean;
      expiresAt?: string | null;
    } | null;
    setBusy(false);
    if (!response.ok) {
      setSaveNote({ text: json?.error ?? "Kaydedilemedi." });
      return;
    }
    setOpen((current) => {
      if (!current) {
        return current;
      }
      return {
        ...current,
        tags: json?.tags ?? current.tags,
        hiddenAt: typeof json?.hidden === "boolean" ? (json.hidden ? new Date().toISOString() : null) : current.hiddenAt,
        originalName: json?.originalName !== undefined ? json.originalName : current.originalName,
        passwordHash: typeof json?.password === "boolean" ? (json.password ? "set" : null) : current.passwordHash,
        expiresAt: json?.expiresAt !== undefined ? json.expiresAt : current.expiresAt,
      };
    });
    router.refresh();
  }

  async function setHidden(ids: string[], hidden: boolean) {
    if (ids.length === 0) {
      return;
    }
    setBusy(true);
    const byId = new Map(items.map((post) => [post.id, post]));
    await Promise.all(
      ids.map((kod) => {
        const post = byId.get(kod);
        if (!hidden && post?.deletedAt) {
          return fetch(`/api/admin/posts/${kod}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "restore" }),
          });
        }
        return fetch(`/api/posts/${kod}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hidden }),
        });
      }),
    );
    setBusy(false);
    router.refresh();
  }

  function tagSelected(tag: string, mode: "add" | "remove" = "add") {
    const extra = cleanTags(tag);
    if (selected.length === 0 || (mode === "add" && extra.length === 0)) {
      return;
    }
    const ids = [...selected];
    const byId = new Map(items.map((post) => [post.id, post]));
    const nextTags: Record<string, string[]> = {};
    for (const kod of ids) {
      const current = byId.get(kod)?.tags ?? [];
      nextTags[kod] = mode === "remove" ? withoutTags(current, extra) : cleanTags([...current, ...extra]);
    }
    setTagOverrides((current) => ({ ...current, ...nextTags }));
    setOpen((current) => (current && nextTags[current.id] ? { ...current, tags: nextTags[current.id] } : current));
    void Promise.all(
      ids.map((kod) =>
        fetch(`/api/posts/${kod}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tags: nextTags[kod] }),
        }),
      ),
    ).then(() => router.refresh());
  }

  async function applySelectedTtl(ttl: string) {
    if (selected.length === 0) {
      return;
    }
    setBusy(true);
    await Promise.all(
      selected.map((kod) =>
        fetch(`/api/posts/${kod}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ttl }),
        }),
      ),
    );
    setBusy(false);
    router.refresh();
  }

  async function removeSelected() {
    if (selected.length === 0) {
      return;
    }
    setBusy(true);
    await Promise.all(
      selected.map((kod) =>
        fetch(`/api/admin/posts/${kod}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "remove", ownerId: owner }),
        }),
      ),
    );
    setBusy(false);
    setAsk(null);
    setSelected([]);
    router.refresh();
  }

  async function purgeSelected() {
    if (selected.length === 0) {
      return;
    }
    setBusy(true);
    await Promise.all(
      selected.map((kod) =>
        fetch(`/api/admin/posts/${kod}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "purge" }),
        }),
      ),
    );
    setBusy(false);
    setAsk(null);
    setSelected([]);
    router.refresh();
  }

  return (
    <>
      <div className="gallery-shell gallery-shell-split space-y-3">
        <div className="gallery-toolbar space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h1 className="min-w-0 truncate text-sm font-semibold text-slate-800 dark:text-white">Yüklemeler</h1>
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-300">
            {filtered.length} · {formatBytes(allBytes)}
          </span>
        </div>
        {saveNote ? (
          <p className="text-xs text-violet-700 dark:text-violet-300">
            {saveNote.text}
            {saveNote.url ? (
              <>
                {" · "}
                <Link href={saveNote.url} className="underline">
                  {saveNote.url}
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
        <div className="grid grid-cols-3 gap-1 lg:grid-cols-1">
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value as KindFilter)}
            className="min-h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            aria-label="Tür"
          >
            {KIND_FILTERS.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
          </select>
          <select
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
            className="min-h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            aria-label="Kullanıcı"
          >
            <option value="all">Tüm kullanıcılar</option>
            {owners.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value as typeof filter)}
            className="min-h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900"
            aria-label="Durum"
          >
            <option value="all">Tüm durumlar</option>
            <option value="live">Yayında</option>
            <option value="hidden">Gizli</option>
            <option value="removed">Galeriden silinenler</option>
          </select>
        </div>
        <GalleryBulkBar
          selectedCount={selected.length}
          allSelected={allFiltered}
          busy={busy}
          deleteLabel="Kalıcı sil"
          copyText={selectedUrls.join("\n")}
          onSelectAll={() => setSelected(allFiltered ? [] : filtered.map((post) => post.id))}
          onHide={() => void setHidden(selected, true)}
          onPublish={() => void setHidden(selected, false)}
          onRemove={() =>
            setAsk({
              message:
                owner === "all"
                  ? `${selected.length} kaydı kullanıcı galerilerinden çıkarmak istiyor musun? Dosya kalıcı silinmez.`
                  : `${selected.length} kaydı bu kullanıcının galerisinden çıkarmak istiyor musun? Dosya kalıcı silinmez.`,
              run: removeSelected,
            })
          }
          onDelete={() =>
            setAsk({
              message: `${selected.length} kaydı kalıcı silmek istiyor musun?`,
              run: purgeSelected,
            })
          }
          onTag={(tag, mode) => void tagSelected(tag, mode)}
          onTtl={(ttl) => void applySelectedTtl(ttl)}
          suggestions={tags}
        />
        </div>

        <div className="min-w-0 space-y-3">
        <TagChips tags={tags} active={tagFilter} onPick={(tag) => setTagFilter((current) => toggleTagFilter(current, tag))} />
        <GalleryListTable
          rows={tableRows}
          selected={selected}
          allSelected={allFiltered}
          showOwner
          showViews
          showGeo
          sort={sort}
          onSort={setSort}
          onToggle={toggleSelected}
          onToggleAll={() => setSelected(allFiltered ? [] : filtered.map((post) => post.id))}
          onOpen={openSelected}
        />
        {remaining > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShown((current) => current + PAGE_SIZE)}
              className="min-h-9 rounded-xl bg-slate-100 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Daha fazla · {remaining}
            </button>
            <button
              type="button"
              onClick={() => setShown(filtered.length)}
              className="min-h-9 rounded-xl bg-slate-800 px-3 text-xs font-semibold text-white hover:bg-slate-700 dark:bg-slate-200 dark:text-slate-900 dark:hover:bg-white"
            >
              Hepsini göster
            </button>
          </div>
        ) : null}
        </div>
      </div>
      {open ? (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
          onClick={() => setOpen(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="relative max-h-[92vh] w-full max-w-4xl overflow-hidden rounded-3xl bg-white shadow-2xl dark:bg-slate-900"
            onClick={(event) => event.stopPropagation()}
          >
            <ModalCloseButton onClick={() => setOpen(null)} />
            <div className="max-h-[92vh] overflow-y-auto p-4 pr-16 sm:p-6 sm:pr-20">
              <p className="mb-3 text-sm font-medium">
                {open.holders.length > 0
                  ? open.holders.map((holder, index) => (
                      <span key={holder.id}>
                        {index > 0 ? <span className="text-slate-400">, </span> : null}
                        <span className={nameColorClass(holder.id)}>{holder.name}</span>
                      </span>
                    ))
                  : (
                    <span className={nameColorClass(open.userId ?? "guest")}>
                      {open.ownerName && open.ownerName !== "—"
                        ? open.ownerName
                        : open.userId
                          ? "Üye"
                          : "Misafir"}
                    </span>
                  )}
                <span className="mt-1 block text-sm font-semibold text-slate-800 dark:text-slate-100">
                  Şehir: {geoField([open.uploadCity, open.uploadCountry].filter(Boolean).join(", "))}
                </span>
              </p>
              <MediaPreview type={open.type} src={open.src} />
              <MediaEditPanel
                post={{ ...open, hiddenAt: open.hiddenAt ?? null }}
                pending={busy}
                deleteLabel="Galeriden çıkar"
                tagError={saveNote && !saveNote.url ? saveNote.text : ""}
                knownTags={tags}
                onPatch={(body) => patchOpen(body)}
                onDelete={() =>
                  setAsk({
                    message: "Bu kaydı kullanıcının galerisinden çıkarmak istiyor musun? Dosya kalıcı silinmez.",
                    run: async () => {
                      await run(open.id, "remove");
                      setAsk(null);
                    },
                  })
                }
              />
              {open.type === "image" || open.type === "video" ? (
                <div className="mt-3 space-y-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void saveToGallery(open.id)}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-2xl bg-violet-600 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-60"
                  >
                    {busy ? "Ekleniyor..." : "Galerime ekle"}
                  </button>
                </div>
              ) : null}
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(open.id, "restore")}
                  className="min-h-10 flex-1 rounded-xl bg-sky-50 text-sm text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"
                >
                  Geri getir
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    setAsk({
                      message: "Bu kaydı kalıcı silmek istiyor musun?",
                      run: async () => {
                        await run(open.id, "purge");
                        setAsk(null);
                      },
                    })
                  }
                  className="min-h-10 flex-1 rounded-xl bg-red-50 text-sm text-red-600"
                >
                  Kalıcı sil
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
      <ConfirmModal
        open={Boolean(ask)}
        message={ask?.message ?? ""}
        pending={busy}
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          if (ask) {
            void ask.run();
          }
        }}
      />
    </>
  );
}
