import { isAdminEmail } from "@/lib/admin";
import { isCrawlerRequest } from "@/lib/crawler";
import { consumeViewOnce, getPost, isPubliclyVisible, isViewOnce, isViewOnceSpent } from "@/lib/posts";
import { getFromR2, isR2Configured, signedGetUrl } from "@/lib/r2";
import { getSession } from "@/lib/session";
import { hasUnlocked } from "@/lib/unlock";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ kod: string }> },
) {
  if (!isR2Configured()) {
    return new Response("R2 ayarlı değil", { status: 503 });
  }

  const { kod } = await params;
  const capture = new URL(request.url).searchParams.get("capture") === "1";
  const [post, session] = await Promise.all([getPost(kod), getSession()]);
  const admin = isAdminEmail(session?.user?.email);

  if (!post) {
    return new Response("Bulunamadı", { status: 404 });
  }

  const owner = Boolean(session?.user?.id && session.user.id === post.userId);
  const privileged = admin || owner;

  if (isViewOnce(post)) {
    if (isCrawlerRequest(request) && !privileged) {
      return new Response("Bulunamadı", { status: 404 });
    }
    if (!privileged && isViewOnceSpent(post)) {
      return new Response("Görüldü", { status: 410 });
    }
  } else if (!isPubliclyVisible(post) && !privileged) {
    return new Response("Bulunamadı", { status: 404 });
  }

  if (post.passwordHash && !privileged) {
    const unlocked = await hasUnlocked(kod);
    if (!unlocked) {
      return new Response("Şifre gerekli", { status: 401 });
    }
  }

  if (isViewOnce(post) && !privileged) {
    await consumeViewOnce(kod);
  }

  if (isViewOnce(post) || capture || post.passwordHash || !isPubliclyVisible(post)) {
    const object = await getFromR2(post.r2Key);
    if (!object.stream) {
      return new Response("Dosya yok", { status: 404 });
    }
    return new Response(object.stream, {
      headers: {
        "Content-Type": post.mime,
        ...(isViewOnce(post) ? { "Content-Disposition": "inline" } : {}),
        "Cache-Control": isViewOnce(post)
          ? "private, no-store, no-cache, max-age=0"
          : "private, max-age=604800, stale-while-revalidate=2592000",
      },
    });
  }

  const url = await signedGetUrl(post.r2Key);
  return Response.redirect(url, 302);
}
