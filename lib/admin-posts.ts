import { desc, eq } from "drizzle-orm";
import { d1Select } from "@/db/d1-http";
import { getDb } from "@/db";
import { posts, user, type Post } from "@/db/schema";

const PAGE = 100;

function cell(row: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (value != null && value !== "") {
      return value;
    }
  }
  return null;
}

function asText(value: unknown) {
  if (value == null || value === "") {
    return null;
  }
  return String(value);
}

function asTime(value: unknown) {
  if (value == null || value === "") {
    return null;
  }
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    return null;
  }
  return new Date(n);
}

function record(columns: string[], row: unknown[]) {
  const out: Record<string, unknown> = {};
  columns.forEach((column, index) => {
    out[column] = row[index];
  });
  return out;
}

function mapPost(row: Record<string, unknown>): Post {
  return {
    id: String(cell(row, "id") ?? ""),
    userId: asText(cell(row, "user_id", "userId")),
    guestKey: asText(cell(row, "guest_key", "guestKey")),
    type: (asText(cell(row, "type")) ?? "image") as Post["type"],
    r2Key: String(cell(row, "r2_key", "r2Key") ?? ""),
    mime: String(cell(row, "mime") ?? ""),
    size: Number(cell(row, "size") ?? 0),
    views: Number(cell(row, "views") ?? 0),
    originalName: asText(cell(row, "original_name", "originalName")),
    passwordHash: asText(cell(row, "password_hash", "passwordHash")),
    expiresAt: asTime(cell(row, "expires_at", "expiresAt")),
    hiddenAt: asTime(cell(row, "hidden_at", "hiddenAt")),
    deletedAt: asTime(cell(row, "deleted_at", "deletedAt")),
    tags: asText(cell(row, "tags")),
    uploadIp: asText(cell(row, "upload_ip", "uploadIp")),
    uploadCity: asText(cell(row, "upload_city", "uploadCity")),
    uploadCountry: asText(cell(row, "upload_country", "uploadCountry")),
    viewOnce: Boolean(Number(cell(row, "view_once", "viewOnce") ?? 0)),
    viewedAt: asTime(cell(row, "viewed_at", "viewedAt")),
    createdAt: asTime(cell(row, "created_at", "createdAt")) ?? new Date(0),
  };
}

async function loadFromD1() {
  const items: { post: Post; ownerName: string | null }[] = [];
  let offset = 0;
  for (;;) {
    const { columns, rows } = await d1Select(
      `SELECT posts.id, posts.user_id, posts.guest_key, posts.type, posts.r2_key, posts.mime, posts.size, posts.views,
              posts.original_name, posts.password_hash, posts.expires_at, posts.hidden_at, posts.deleted_at, posts.tags,
              posts.upload_ip, posts.upload_city, posts.upload_country, posts.view_once, posts.viewed_at, posts.created_at,
              user.name AS owner_name
       FROM posts
       LEFT JOIN user ON user.id = posts.user_id
       ORDER BY posts.created_at DESC, posts.id DESC
       LIMIT ${PAGE} OFFSET ${offset}`,
    );
    for (const row of rows) {
      const obj = record(columns, row);
      items.push({
        post: mapPost(obj),
        ownerName: asText(cell(obj, "owner_name", "name")),
      });
    }
    if (rows.length < PAGE) {
      break;
    }
    offset += rows.length;
    if (offset > 50_000) {
      break;
    }
  }
  return items;
}

async function loadFromSqlite() {
  const db = await getDb();
  const items: { post: Post; ownerName: string | null }[] = [];
  let offset = 0;
  for (;;) {
    const batch = await db
      .select({
        post: posts,
        ownerName: user.name,
      })
      .from(posts)
      .leftJoin(user, eq(posts.userId, user.id))
      .orderBy(desc(posts.createdAt), desc(posts.id))
      .limit(PAGE)
      .offset(offset);
    items.push(...batch);
    if (batch.length < PAGE) {
      break;
    }
    offset += batch.length;
    if (offset > 50_000) {
      break;
    }
  }
  return items;
}

export async function loadAdminPostRows() {
  if (process.env.CLOUDFLARE_D1_DATABASE_ID && process.env.CLOUDFLARE_API_TOKEN) {
    return loadFromD1();
  }
  return loadFromSqlite();
}
