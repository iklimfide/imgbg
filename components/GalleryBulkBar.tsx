"use client";

import { useState } from "react";
import { CopyButton } from "@/components/CopyLink";
import { TagSuggestInput } from "@/components/TagEditor";
import { TTL_OPTIONS } from "@/lib/quota";

const TTL_SHORT: Record<string, string> = {
  "1m": "1 dk",
  "5m": "5 dk",
  "1d": "1 gün",
  "1mo": "1 ay",
  "1y": "1 yıl",
  forever: "Kalıcı",
};

const selectClass =
  "min-h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950";

export function GalleryBulkBar({
  selectedCount,
  allSelected,
  busy,
  deleteLabel = "Sil",
  copyText,
  onSelectAll,
  onHide,
  onPublish,
  onRemove,
  onDelete,
  onTag,
  onTtl,
  suggestions = [],
}: {
  selectedCount: number;
  allSelected: boolean;
  busy?: boolean;
  deleteLabel?: string;
  copyText: string;
  onSelectAll: () => void;
  onHide: () => void;
  onPublish: () => void;
  onRemove?: () => void;
  onDelete: () => void;
  onTag: (tag: string, mode: "add" | "remove") => void;
  onTtl?: (ttl: string) => void;
  suggestions?: string[];
}) {
  const empty = selectedCount === 0;
  const [ttlKey, setTtlKey] = useState("forever");
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={onSelectAll}
          className="min-h-8 shrink-0 rounded-lg bg-sky-50 px-2 text-xs font-medium text-sky-800 dark:bg-sky-950/40 dark:text-sky-200"
        >
          {allSelected ? "Seçimi kaldır" : "Hepsini seç"}
        </button>
        <select
          disabled={busy || empty}
          defaultValue=""
          aria-label="Durum işlemi"
          onChange={(event) => {
            const value = event.target.value;
            event.target.value = "";
            if (value === "hide") {
              onHide();
            } else if (value === "publish") {
              onPublish();
            }
          }}
          className={selectClass}
        >
          <option value="" disabled>
            Durum
          </option>
          <option value="hide">Gizle</option>
          <option value="publish">Yayına al</option>
        </select>
        <select
          disabled={busy || empty}
          defaultValue=""
          aria-label="Silme işlemi"
          onChange={(event) => {
            const value = event.target.value;
            event.target.value = "";
            if (value === "remove") {
              onRemove?.();
            } else if (value === "delete") {
              onDelete();
            }
          }}
          className={selectClass}
        >
          <option value="" disabled>
            Sil
          </option>
          {onRemove ? <option value="remove">Galeriden çıkar</option> : null}
          <option value="delete">{deleteLabel}</option>
        </select>
        <CopyButton text={copyText} compact disabled={empty} label="Kopyala" />
      </div>
      <form
        className="flex min-w-0 gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const value = String(new FormData(form).get("tag") ?? "");
          const submitter = (event.nativeEvent as SubmitEvent).submitter;
          const mode = submitter instanceof HTMLButtonElement && submitter.value === "remove" ? "remove" : "add";
          form.reset();
          onTag(value, mode);
        }}
      >
        <TagSuggestInput
          name="tag"
          suggestions={suggestions}
          disabled={busy || empty}
          placeholder="etiket"
          className="min-h-8 w-full rounded-lg border border-slate-200 px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
          onChoose={(tag) => onTag(tag, "add")}
        />
        <button
          type="submit"
          name="mode"
          value="add"
          disabled={busy || empty}
          className="min-h-8 rounded-lg bg-violet-600 px-2 text-xs font-medium text-white disabled:opacity-40"
        >
          Ekle
        </button>
        <button
          type="submit"
          name="mode"
          value="remove"
          disabled={busy || empty}
          title="Boş bırakırsan seçilenlerin tüm etiketleri silinir"
          className="min-h-8 rounded-lg bg-rose-50 px-2 text-xs font-medium text-rose-700 disabled:opacity-40 dark:bg-rose-950/40 dark:text-rose-200"
        >
          Kaldır
        </button>
      </form>
      {onTtl ? (
        <div className="flex min-w-0 gap-1">
          <select
            value={ttlKey}
            disabled={busy || empty}
            onChange={(event) => setTtlKey(event.target.value)}
            className={selectClass}
          >
            {TTL_OPTIONS.map((option) => (
              <option key={option.key} value={option.key}>
                {TTL_SHORT[option.key] ?? option.label}
              </option>
            ))}
            <option value="forever">{TTL_SHORT.forever}</option>
          </select>
          <button
            type="button"
            disabled={busy || empty}
            onClick={() => onTtl(ttlKey)}
            className="min-h-8 rounded-lg bg-sky-600 px-2 text-xs font-medium text-white disabled:opacity-40"
          >
            Süre
          </button>
        </div>
      ) : null}
    </div>
  );
}
