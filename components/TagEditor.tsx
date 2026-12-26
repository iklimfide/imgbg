"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { cleanTags, MAX_TAG_LEN, UNTAGGED } from "@/lib/tags";

export function TagSuggestInput({
  name,
  value,
  suggestions,
  skip = [],
  disabled,
  placeholder,
  className,
  onChange,
  onChoose,
  onKeyDown,
}: {
  name?: string;
  value?: string;
  suggestions: string[];
  skip?: string[];
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  onChange?: (value: string) => void;
  onChoose?: (tag: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [inner, setInner] = useState("");
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);
  const draft = value ?? inner;
  function setDraft(next: string) {
    if (value === undefined) {
      setInner(next);
    }
    onChange?.(next);
  }
  const blocked = useMemo(
    () => new Set([UNTAGGED, ...skip].map((tag) => tag.toLocaleLowerCase("tr"))),
    [skip],
  );
  const query = draft.trim().toLocaleLowerCase("tr");
  const list = suggestions
    .filter((tag) => {
      if (blocked.has(tag.toLocaleLowerCase("tr"))) {
        return false;
      }
      return !query || tag.toLocaleLowerCase("tr").includes(query);
    })
    .slice(0, 48);

  function place() {
    const node = inputRef.current;
    if (!node) {
      return;
    }
    const rect = node.getBoundingClientRect();
    setBox({ top: rect.bottom + 4, left: rect.left, width: Math.max(rect.width, 160) });
  }

  useEffect(() => {
    if (!open) {
      return;
    }
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!form) {
      return;
    }
    function onReset() {
      setInner("");
    }
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, []);

  return (
    <div className="relative min-w-0 flex-1">
      <input
        ref={inputRef}
        name={name}
        value={draft}
        maxLength={MAX_TAG_LEN * 4}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={() => {
          setOpen(true);
          place();
        }}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        className={className}
      />
      {open && list.length > 0 && box
        ? createPortal(
            <ul
              className="fixed z-[90] max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
              style={{ top: box.top, left: box.left, width: box.width }}
            >
              {list.map((tag) => (
                <li key={tag}>
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setOpen(false);
                      onChoose?.(tag);
                      setDraft(onChoose ? "" : tag);
                    }}
                    className="flex w-full px-2.5 py-1.5 text-left text-xs text-slate-700 hover:bg-violet-50 dark:text-slate-200 dark:hover:bg-violet-950/40"
                  >
                    #{tag}
                  </button>
                </li>
              ))}
            </ul>,
            document.body,
          )
        : null}
    </div>
  );
}

export function TagChips({
  tags,
  active,
  onPick,
}: {
  tags: string[];
  active?: string | string[] | null;
  onPick: (tag: string | null) => void;
}) {
  const selected = !active ? [] : Array.isArray(active) ? active : [active];
  const none = selected.includes(UNTAGGED);
  const allOff = selected.length === 0;
  return (
    <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <button
        type="button"
        onClick={() => onPick(null)}
        className={`inline-flex min-h-8 shrink-0 items-center rounded-full px-2.5 text-[11px] font-medium sm:text-xs ${
          allOff
            ? "bg-sky-600 text-white"
            : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300"
        }`}
      >
        Tümü
      </button>
      <button
        type="button"
        onClick={() => onPick(none ? null : UNTAGGED)}
        className={`inline-flex min-h-8 shrink-0 items-center rounded-full px-2.5 text-[11px] font-medium sm:text-xs ${
          none
            ? "bg-amber-600 text-white"
            : "bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-200"
        }`}
      >
        Etiketsiz
      </button>
      {tags.map((tag) => {
        const on = selected.some((item) => item.toLocaleLowerCase("tr") === tag.toLocaleLowerCase("tr"));
        return (
          <button
            key={tag}
            type="button"
            onClick={() => onPick(tag)}
            className={`inline-flex min-h-8 shrink-0 items-center rounded-full px-2.5 text-[11px] font-medium sm:text-xs ${
              on
                ? "bg-violet-600 text-white"
                : "bg-violet-50 text-violet-800 hover:bg-violet-100 dark:bg-violet-950/50 dark:text-violet-200"
            }`}
          >
            #{tag}
          </button>
        );
      })}
    </div>
  );
}

export function TagEditor({
  tags,
  knownTags = [],
  pending = false,
  onChange,
}: {
  tags: string[];
  knownTags?: string[];
  pending?: boolean;
  onChange: (tags: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  function add(raw = draft) {
    const extra = cleanTags(raw);
    if (extra.length === 0) {
      return;
    }
    onChange(cleanTags([...tags, ...extra]));
    setDraft("");
  }

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-slate-700 dark:text-slate-200">Etiketler</p>
      <div className="flex flex-wrap gap-1">
        {tags.length === 0 ? <span className="text-xs text-slate-400">Etiket yok</span> : null}
        {tags.map((tag) => (
          <button
            key={tag}
            type="button"
            disabled={pending}
            onClick={() => onChange(tags.filter((item) => item !== tag))}
            className="inline-flex min-h-8 items-center gap-1 rounded-full bg-violet-100 px-2.5 text-xs font-medium text-violet-800 hover:bg-violet-200 disabled:opacity-50 dark:bg-violet-950/60 dark:text-violet-200"
          >
            #{tag}
            <span aria-hidden>×</span>
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <TagSuggestInput
          value={draft}
          suggestions={knownTags}
          skip={tags}
          disabled={pending}
          placeholder="komik, hazal, ben"
          className="min-h-10 w-full rounded-xl border border-slate-200 px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
          onChange={setDraft}
          onChoose={(tag) => add(tag)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <button
          type="button"
          disabled={pending || cleanTags(draft).length === 0}
          onClick={() => add()}
          className="min-h-10 rounded-xl bg-violet-600 px-3 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-50"
        >
          Ekle
        </button>
      </div>
    </div>
  );
}
