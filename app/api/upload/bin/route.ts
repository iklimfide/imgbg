import type { NextRequest } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import {
  assemblePutParts,
  isR2Configured,
  putPartKey,
  thumbR2Key,
  uploadToR2,
} from "@/lib/r2";
import { readPutToken } from "@/lib/unlock";

export const maxDuration = 60;

const MAX_PART_BYTES = 4 * 1024 * 1024;
const MAX_PARTS = 40;

function jsonError(code: string, error: string, status = 400) {
  return Response.json({ error, code, status }, { status });
}

function clientIp(headers: Headers) {
  return (
    headers.get("cf-connecting-ip") ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip") ||
    "unknown"
  );
}

function allowedKey(r2Key: string, key: string) {
  return key === r2Key || key === thumbR2Key(r2Key);
}

export async function POST(request: NextRequest) {
  try {
    if (!isR2Configured()) {
      return jsonError("R2_ENV", "Cloudflare R2 henüz ayarlanmadı.", 503);
    }
    if (!rateLimit(`upload-bin:${clientIp(request.headers)}`, 200, 10 * 60 * 1000)) {
      return jsonError("RATE", "Çok fazla yükleme. Biraz bekleyip tekrar dene.", 429);
    }

    const query = request.nextUrl.searchParams;
    const grant = readPutToken(query.get("token") ?? undefined);
    if (!grant) {
      return jsonError("PUT_TOKEN", "Yükleme anahtarı geçersiz veya süresi doldu.");
    }

    const kod = String(query.get("kod") ?? "");
    const key = String(query.get("key") ?? "");
    const index = Number(query.get("index") ?? 0);
    const count = Number(query.get("count") ?? 1);
    if (kod !== grant.kod || !allowedKey(grant.r2Key, key)) {
      return jsonError("PUT_KEY", "Yükleme hedefi uyuşmuyor.");
    }
    if (!Number.isInteger(index) || !Number.isInteger(count) || index < 0 || count < 1 || count > MAX_PARTS || index >= count) {
      return jsonError("PUT_PART", "Yükleme parçası geçersiz.");
    }

    const mime = key === thumbR2Key(grant.r2Key) ? "image/webp" : grant.mime;
    const body = Buffer.from(await request.arrayBuffer());
    if (body.length < 1) {
      return jsonError("EMPTY", "Dosya boş.");
    }
    if (body.length > MAX_PART_BYTES) {
      return jsonError("SIZE", "Parça çok büyük.", 413);
    }

    if (count === 1) {
      if (body.length > grant.maxBytes) {
        return jsonError("SIZE", "Dosya çok büyük.", 413);
      }
      await uploadToR2(key, body, mime);
      return Response.json({ ok: true });
    }

    await uploadToR2(putPartKey(kod, index), body, "application/octet-stream");
    if (index !== count - 1) {
      return Response.json({ ok: true, part: index });
    }

    await assemblePutParts(kod, count, key, mime, grant.maxBytes);
    return Response.json({ ok: true });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Yükleme başarısız.";
    return jsonError("PROXY_PUT", message, 500);
  }
}
