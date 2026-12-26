import { notFound } from "next/navigation";
import { AdminGallery, type AdminPostCard } from "@/components/AdminGallery";
import { loadAdminPostRows } from "@/lib/admin-posts";
import { isAdminEmail } from "@/lib/admin";
import { getSession } from "@/lib/session";
import { publicMediaUrl, publicThumbUrl } from "@/lib/r2";
import { getSiteUrl, shareUrl } from "@/lib/site";
import { parseTags, uniqueTags } from "@/lib/tags";
import { displayName } from "@/lib/username";

export const dynamic = "force-dynamic";

function iso(value: Date | number | string | null | undefined) {
  if (!value) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export default async function PerlaPage() {
  const session = await getSession();
  if (!isAdminEmail(session?.user?.email)) {
    notFound();
  }

  const origin = getSiteUrl();
  const items = await loadAdminPostRows();

  function holderLabel(name: string | null, userId: string | null) {
    const trimmed = name?.trim();
    if (trimmed) {
      return displayName(trimmed);
    }
    return userId ? "Üye" : "Misafir";
  }

  const groups = new Map<string, typeof items>();
  for (const item of items) {
    const key = item.post.r2Key || item.post.id;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }

  function stamp(value: Date | number | string | null | undefined) {
    if (!value) {
      return 0;
    }
    const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
    return Number.isNaN(time) ? 0 : time;
  }

  const cards: AdminPostCard[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => stamp(b.post.createdAt) - stamp(a.post.createdAt));
    const live = group.filter((item) => !item.post.deletedAt);
    const source = (live[0] ?? group[0]).post;
    const holders: { id: string; name: string }[] = [];
    for (const item of live.length ? live : group) {
      const id = item.post.userId ?? "guest";
      const name = holderLabel(item.ownerName, item.post.userId);
      if (!holders.some((holder) => holder.id === id)) {
        holders.push({ id, name });
      }
    }
    const tagSource = live.length ? live : group;
    const tags = uniqueTags(tagSource.map((item) => ({ tags: parseTags(item.post.tags) })));
    const views = tagSource.reduce((sum, item) => sum + (item.post.views ?? 0), 0);
    const allHidden = live.length > 0 && live.every((item) => item.post.hiddenAt);
    const geo =
      [...group].find((item) => {
        const row = item.post as typeof item.post & {
          upload_ip?: string | null;
          upload_city?: string | null;
          upload_country?: string | null;
        };
        return row.uploadIp || row.uploadCity || row.uploadCountry || row.upload_ip || row.upload_city || row.upload_country;
      })?.post ?? source;
    const geoRow = geo as typeof geo & {
      upload_ip?: string | null;
      upload_city?: string | null;
      upload_country?: string | null;
    };
    cards.push({
      id: source.id,
      userId: source.userId,
      holders,
      type: source.type,
      r2Key: source.r2Key,
      mime: source.mime,
      size: source.size,
      originalName: source.originalName,
      ownerName: holders.length
        ? holders.map((holder) => holder.name).join(", ")
        : source.userId
          ? "Üye"
          : "Misafir",
      passwordHash: source.passwordHash,
      deletedAt: live.length ? null : iso(source.deletedAt),
      hiddenAt: allHidden ? iso(source.hiddenAt) : null,
      expiresAt: iso(source.expiresAt),
      views,
      createdAt: iso(source.createdAt) ?? new Date().toISOString(),
      uploadIp: geoRow.uploadIp ?? geoRow.upload_ip ?? null,
      uploadCity: geoRow.uploadCity ?? geoRow.upload_city ?? null,
      uploadCountry: geoRow.uploadCountry ?? geoRow.upload_country ?? null,
      pageUrl: shareUrl(source.id, origin),
      src: publicMediaUrl(source.id, source.r2Key, Boolean(source.passwordHash)),
      thumbSrc:
        source.type === "video"
          ? publicThumbUrl(source.id, source.r2Key, Boolean(source.passwordHash))
          : publicMediaUrl(source.id, source.r2Key, Boolean(source.passwordHash)),
      tags,
    });
  }

  cards.sort((a, b) => stamp(b.createdAt) - stamp(a.createdAt) || b.id.localeCompare(a.id));
  return <AdminGallery posts={cards} />;
}
