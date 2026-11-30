import { preload } from "react-dom";
import { MediaPreview } from "@/components/MediaPreview";
import { OnceReveal } from "@/components/OnceReveal";
import { isViewOnce } from "@/lib/posts";
import { mediaSrc } from "@/lib/r2";
import type { Post } from "@/db/schema";

export async function MediaView({
  post,
  holdOnce = false,
}: {
  post: Post;
  holdOnce?: boolean;
}) {
  if (holdOnce && isViewOnce(post)) {
    return <OnceReveal kod={post.id} type={post.type} />;
  }
  const src = await mediaSrc(post.id, post.r2Key, Boolean(post.passwordHash) || isViewOnce(post));
  const as = post.type === "video" ? "video" : post.type === "audio" ? "audio" : "image";
  preload(src, { as, type: post.mime, fetchPriority: "high" });
  return <MediaPreview type={post.type} src={src} />;
}
