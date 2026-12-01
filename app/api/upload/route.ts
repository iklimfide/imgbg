import type { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { posts, type Post } from "@/db/schema";
import { isAdminEmail } from "@/lib/admin";
import { hashSharePassword } from "@/lib/password";
import { fileBaseName, findExistingUpload } from "@/lib/existing-upload";
import { resolveClientGeo } from "@/lib/client-geo";
import { guestKeyFromRequest, usedStorage } from "@/lib/posts";
import { fileLimit, formatMb, resolveExpiry, storageLimit, ttlLabel } from "@/lib/quota";
import { ensureR2Cors, headFromR2, isR2Configured, signedPutUrl, thumbR2Key } from "@/lib/r2";
import { ensureThumb } from "@/lib/thumb";
import { rateLimit } from "@/lib/rate-limit";
import { getSession } from "@/lib/session";
import { createShortCode } from "@/lib/short-code";
import { ALLOWED_TYPES, mimeFromFileName, parseMediaKind } from "@/lib/site";
import { makeDeleteToken, makePutToken } from "@/lib/unlock";

export const maxDuration = 60;

type PrepareBody = {
  step?: string;
  kind?: string;
  ttl?: string;
  password?: string;
  name?: string;
  size?: number;
  mime?: string;
  kod?: string;
  viewOnce?: boolean;
};

type Ctx = {
  user: { id: string } | null;
  isMember: boolean;
  isAdmin: boolean;
  guestKey: string | null;
  uploadIp: string;
  uploadCity: string | null;
  uploadCountry: string | null;
};

function guestKeyFromHeaders(headerList: Headers) {
  const forwarded = headerList.get("x-forwarded-for");
  const fake = new Request("http://local", {
    headers: {
      "x-forwarded-for": forwarded ?? "",
      "x-real-ip": headerList.get("x-real-ip") ?? "",
    },
  });
  return guestKeyFromRequest(fake);
}

function resolveMime(mime: string | undefined, name: string) {
  const hint = (mime ?? "").split(";")[0].trim().toLowerCase();
  return ALLOWED_TYPES[hint] ? hint : mimeFromFileName(name);
}

function jsonError(code: string, error: string, status = 400) {
  return Response.json({ error, code, status }, { status });
}

function failMessage(cause: unknown) {
  return cause instanceof Error ? cause.message : "Yükleme başarısız.";
}

async function persistGeo(id: string, ctx: Ctx) {
  const geo = { ip: ctx.uploadIp, city: ctx.uploadCity, country: ctx.uploadCountry };
  if (process.env.CLOUDFLARE_D1_DATABASE_ID && process.env.CLOUDFLARE_API_TOKEN) {
    const { setPostGeo } = await import("@/db/d1-http");
    await setPostGeo(id, geo);
    return;
  }
  const db = await getDb();
  await db
    .update(posts)
    .set({ uploadIp: geo.ip, uploadCity: geo.city, uploadCountry: geo.country })
    .where(eq(posts.id, id));
}

function existingResponse(row: Post) {
  return Response.json({
    kod: row.id,
    existing: true,
    deleteToken: makeDeleteToken(row.id),
    mime: row.mime,
    protected: Boolean(row.passwordHash),
    permanent: !row.expiresAt,
    ttlLabel: "Dosya zaten yüklü. Galerine bakabilirsin.",
  });
}

export async function POST(request: NextRequest) {
  try {
    if (!isR2Configured()) {
      return jsonError(
        "R2_ENV",
        "Cloudflare R2 henüz ayarlanmadı. Vercel env içine R2 anahtarlarını yaz.",
        503,
      );
    }

    const session = await getSession();
    const user = session?.user ?? null;
    const isMember = Boolean(user);
    const isAdmin = isAdminEmail(user?.email);
    const guestKey = isMember ? null : guestKeyFromHeaders(request.headers);
    const geo = await resolveClientGeo(request.headers);
    const ctx: Ctx = {
      user,
      isMember,
      isAdmin,
      guestKey,
      uploadIp: geo.ip,
      uploadCity: geo.city,
      uploadCountry: geo.country,
    };

    const body = (await request.json().catch(() => null)) as PrepareBody | null;
    if (!body) {
      return jsonError("BAD_JSON", "İstek okunamadı.");
    }
    if (body.step === "complete") {
      return await completeUpload(body, ctx);
    }
    if (ctx.user?.id) {
      const existing = await findExistingUpload({
        userId: ctx.user.id,
        name: fileBaseName(String(body.name ?? "")),
        size: Number(body.size ?? 0),
        kind: parseMediaKind(body.kind ?? "image"),
      });
      if (existing) {
        await persistGeo(existing.id, ctx).catch(() => undefined);
        return existingResponse(existing);
      }
    }
    const limitKey = isMember ? `upload:user:${user!.id}` : `upload:guest:${guestKey}`;
    if (!isAdmin && !rateLimit(limitKey, isMember ? 1000 : 25, 10 * 60 * 1000)) {
      return jsonError("RATE", "Çok fazla yükleme. Biraz bekleyip tekrar dene.", 429);
    }
    return await prepareUpload(body, ctx);
  } catch (cause) {
    return jsonError("UPLOAD_500", failMessage(cause), 500);
  }
}

async function prepareUpload(body: PrepareBody, ctx: Ctx) {
  const kind = parseMediaKind(body.kind ?? "image");
  const mimeHint = resolveMime(body.mime, String(body.name ?? ""));
  const meta = ALLOWED_TYPES[mimeHint];
  const size = Number(body.size ?? 0);
  if (!meta || meta.type !== kind) {
    return jsonError("MIME", `Bu dosya bu sekmeye uygun değil. (${mimeHint || "boş tür"})`);
  }
  const maxBytes = fileLimit(ctx.isMember, meta.type, ctx.isAdmin);
  if (Number.isFinite(maxBytes) && size > maxBytes) {
    return jsonError("SIZE", `Dosya boyutunuz çok büyük. İzin verilen ${formatMb(maxBytes)}MB`);
  }
  const used = await usedStorage(
    ctx.isMember ? { userId: ctx.user!.id } : { guestKey: ctx.guestKey! },
  ).catch(() => 0);
  const cap = storageLimit(ctx.isMember, ctx.isAdmin);
  if (Number.isFinite(cap) && used + size > cap) {
    return jsonError("QUOTA", "Depolama dolu.");
  }

  try {
    const kod = await createShortCode();
    const folder = ctx.isMember ? ctx.user!.id : `guest/${ctx.guestKey}`;
    const r2Key = `uploads/${folder}/${kod}.${meta.ext}`;
    void ensureR2Cors();
    const putUrl = await signedPutUrl(r2Key, mimeHint);
    const thumbKey = meta.type === "video" ? thumbR2Key(r2Key) : undefined;
    const thumbPutUrl = thumbKey ? await signedPutUrl(thumbKey, "image/webp") : undefined;
    const putToken = makePutToken({
      kod,
      r2Key,
      mime: mimeHint,
      maxBytes: Number.isFinite(maxBytes) ? maxBytes : 80 * 1024 * 1024,
    });
    return Response.json({
      kod,
      r2Key,
      putUrl,
      thumbR2Key: thumbKey,
      thumbPutUrl,
      putToken,
      mime: mimeHint,
      ext: meta.ext,
    });
  } catch (cause) {
    return jsonError("PREPARE", failMessage(cause), 500);
  }
}

async function completeUpload(body: PrepareBody, ctx: Ctx) {
  const kod = String(body.kod ?? "");
  if (!/^[a-z0-9]{8}$/.test(kod)) {
    return jsonError("KOD", "Kod geçersiz.");
  }
  const kind = parseMediaKind(body.kind ?? "image");
  const mimeHint = resolveMime(body.mime, String(body.name ?? ""));
  const meta = ALLOWED_TYPES[mimeHint];
  if (!meta || meta.type !== kind) {
    return jsonError("MIME", `Bu dosya bu sekmeye uygun değil. (${mimeHint || "boş tür"})`);
  }
  const ttl = typeof body.ttl === "string" ? body.ttl : "1mo";
  const viewOnce = body.viewOnce === true;
  const password = typeof body.password === "string" ? body.password.trim() : "";
  if (password && (password.length < 4 || password.length > 64)) {
    return jsonError("PASSWORD", "Şifre 4-64 karakter olmalı.");
  }

  const folder = ctx.isMember ? ctx.user!.id : `guest/${ctx.guestKey}`;
  const r2Key = `uploads/${folder}/${kod}.${meta.ext}`;
  const head = await headFromR2(r2Key);
  if (!head || head.size < 1) {
    return jsonError("R2_HEAD", "Dosya R2'ye yazılamadı.");
  }

  const maxBytes = fileLimit(ctx.isMember, meta.type, ctx.isAdmin);
  if (Number.isFinite(maxBytes) && head.size > maxBytes) {
    return jsonError("SIZE", `Dosya boyutunuz çok büyük. İzin verilen ${formatMb(maxBytes)}MB`);
  }

  try {
    const expiresAt = resolveExpiry(ctx.isMember, ttl, meta.type);
    if (process.env.CLOUDFLARE_D1_DATABASE_ID && process.env.CLOUDFLARE_API_TOKEN) {
      const { ensureUploadGeoColumns } = await import("@/db/d1-http");
      await ensureUploadGeoColumns();
    }
    const db = await getDb();
    await db.insert(posts).values({
      id: kod,
      userId: ctx.user?.id ?? null,
      guestKey: ctx.guestKey,
      type: meta.type,
      r2Key,
      mime: mimeHint,
      size: head.size,
      originalName: typeof body.name === "string" ? body.name : null,
      passwordHash: password ? hashSharePassword(password) : null,
      expiresAt,
      uploadIp: ctx.uploadIp,
      uploadCity: ctx.uploadCity,
      uploadCountry: ctx.uploadCountry,
      viewOnce,
      createdAt: new Date(),
    });
    await persistGeo(kod, ctx);

    if (meta.type === "image" && !viewOnce) {
      void ensureThumb(r2Key).catch(() => undefined);
    }

    return Response.json({
      kod,
      deleteToken: makeDeleteToken(kod),
      protected: Boolean(password),
      permanent: !expiresAt,
      expiresAt: expiresAt?.toISOString() ?? null,
      ttlLabel: [
        ttlLabel(ctx.isMember || ttl !== "forever" ? ttl : "1y", meta.type),
        viewOnce ? "Tek kullanımlık." : "",
      ]
        .filter(Boolean)
        .join(" "),
    });
  } catch (cause) {
    return jsonError("COMPLETE", failMessage(cause), 500);
  }
}
