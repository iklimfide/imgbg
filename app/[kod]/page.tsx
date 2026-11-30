import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MediaView } from "@/components/MediaView";
import { OnceGone } from "@/components/OnceReveal";
import { SaveToGallery } from "@/components/SaveToGallery";
import { SharePromo } from "@/components/SharePromo";
import { UnlockForm } from "@/components/UnlockForm";
import { isAdminEmail } from "@/lib/admin";
import { getLivePost, getPost, incrementViews, isExpired, isViewOnce, isViewOnceSpent } from "@/lib/posts";
import { publicMediaUrl } from "@/lib/r2";
import { getSession } from "@/lib/session";
import { NO_INDEX } from "@/lib/seo";
import { SITE_NAME, getSiteUrl, shareUrl } from "@/lib/site";
import { hasUnlocked } from "@/lib/unlock";

function absoluteUrl(path: string) {
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return path;
  }
  return `${getSiteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ kod: string }>;
}): Promise<Metadata> {
  const { kod } = await params;
  const site = getSiteUrl();
  const logo = `${site}/logo.png`;
  const page = shareUrl(kod, site);

  if (!/^[a-z0-9]{8}$/.test(kod)) {
    return { title: { absolute: SITE_NAME }, robots: NO_INDEX };
  }

  const live = await getLivePost(kod);
  const spent = !live ? await getPost(kod) : null;
  if (spent && isViewOnceSpent(spent)) {
    const title = `Görüldü · ${SITE_NAME}`;
    const description = "Bu tek kullanımlık içerik bir kez görüntülendi.";
    return {
      title: { absolute: title },
      description,
      robots: NO_INDEX,
      openGraph: { title, description, url: page, siteName: SITE_NAME, type: "website", images: [{ url: logo, alt: SITE_NAME }] },
      twitter: { card: "summary", title, description, images: [logo] },
    };
  }

  const post = live;
  if (!post) {
    return {
      title: { absolute: `Süre doldu · ${SITE_NAME}` },
      description: "Bu medyanın süresi dolmuş. Lütfen link sahibi ile iletişime geçiniz.",
      robots: NO_INDEX,
      openGraph: { url: page, images: [{ url: logo, alt: SITE_NAME }] },
    };
  }

  if (isViewOnce(post)) {
    const title = `Tek kullanımlık · ${SITE_NAME}`;
    const description = "Bu içerik bir kez görüntülenir.";
    return {
      title: { absolute: title },
      description,
      robots: NO_INDEX,
      alternates: { canonical: page },
      openGraph: { title, description, url: page, siteName: SITE_NAME, type: "website", images: [{ url: logo, alt: SITE_NAME }] },
      twitter: { card: "summary", title, description, images: [logo] },
    };
  }

  if (post.passwordHash) {
    const title = `Şifreli paylaşım · ${SITE_NAME}`;
    const description = "Bu içerik şifre ile korunuyor.";
    return {
      title: { absolute: title },
      description,
      robots: NO_INDEX,
      alternates: { canonical: page },
      openGraph: { title, description, url: page, siteName: SITE_NAME, type: "website", images: [{ url: logo, alt: SITE_NAME }] },
      twitter: { card: "summary", title, description, images: [logo] },
    };
  }

  const kindLabel = post.type === "video" ? "Video" : post.type === "audio" ? "Ses kaydı" : "Resim";
  const title = `${kindLabel} · ${SITE_NAME}`;
  const description = `${kindLabel} ${SITE_NAME} üzerinde paylaşıldı.`;
  const file = absoluteUrl(publicMediaUrl(post.id, post.r2Key, false));
  const image = post.type === "image" ? file : logo;

  return {
    title: { absolute: title },
    description,
    robots: NO_INDEX,
    alternates: { canonical: page },
    openGraph: {
      title,
      description,
      url: page,
      siteName: SITE_NAME,
      type: post.type === "video" ? "video.other" : "website",
      images: [{ url: image, alt: title }],
      ...(post.type === "video" ? { videos: [{ url: file, type: post.mime }] } : {}),
    },
    twitter: {
      card: post.type === "image" ? "summary_large_image" : "summary",
      title,
      description,
      images: [image],
    },
  };
}

export default async function PaylasimPage({
  params,
}: {
  params: Promise<{ kod: string }>;
}) {
  const { kod } = await params;
  if (!/^[a-z0-9]{8}$/.test(kod)) {
    notFound();
  }

  const [session, live] = await Promise.all([getSession(), getLivePost(kod)]);
  const admin = isAdminEmail(session?.user?.email);
  let post = live;
  let adminOnly = false;
  if (!post) {
    const spent = await getPost(kod);
    if (spent && isViewOnceSpent(spent) && !admin) {
      return (
        <div className="mx-auto w-full max-w-3xl">
          <OnceGone />
        </div>
      );
    }
    if (admin && spent) {
      post = spent;
      adminOnly = true;
    }
  }
  if (!post) {
    notFound();
  }

  const isOwner = Boolean(session?.user?.id && session.user.id === post.userId);
  const unlocked = admin || (post.passwordHash ? isOwner || (await hasUnlocked(kod)) : true);

  if (!unlocked) {
    return <UnlockForm kod={kod} />;
  }

  if (!adminOnly && !isOwner && !isViewOnce(post)) {
    void incrementViews(kod);
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 sm:space-y-5">
      <MediaView post={post} holdOnce={!adminOnly && isViewOnce(post)} />
      {!adminOnly && !isViewOnce(post) ? (
        <>
          <SaveToGallery kod={kod} signedIn={Boolean(session?.user)} owned={isOwner} />
          <SharePromo />
        </>
      ) : null}
      {adminOnly ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          Bu paylaşım kullanıcılara kapalı
          {post.deletedAt ? " · silindi" : ""}
          {post.hiddenAt ? " · gizli" : ""}
          {isExpired(post) ? " · süresi doldu" : ""}. Yalnızca sende görünür.
        </p>
      ) : null}
    </div>
  );
}
