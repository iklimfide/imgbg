import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drizzle, type SqliteRemoteDatabase } from "drizzle-orm/sqlite-proxy";
import * as schema from "./schema";

type RawResponse = {
  success?: boolean;
  errors?: { code?: number; message?: string }[];
  result?: {
    results?: { columns?: string[]; rows?: unknown[][] } | unknown[];
    meta?: unknown;
  }[];
};

function env(name: string) {
  return process.env[name]?.trim() ?? "";
}

function d1Error(status: number, json: RawResponse) {
  const item = json.errors?.[0];
  const detail = item?.message ?? "D1 sorgusu başarısız";
  const code = item?.code ? ` ${item.code}` : "";
  return new Error(`D1_${status}${code}: ${detail}`);
}

export async function execD1(sql: string, params: unknown[] = []) {
  return d1Raw(sql, params);
}

export async function d1Select(sql: string, params: unknown[] = []) {
  const account = env("CLOUDFLARE_ACCOUNT_ID");
  const databaseId = env("CLOUDFLARE_D1_DATABASE_ID");
  const token = env("CLOUDFLARE_API_TOKEN");
  if (!account || !databaseId || !token) {
    throw new Error("D1 env eksik: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID, CLOUDFLARE_API_TOKEN");
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${databaseId}/raw`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sql, params }),
      cache: "no-store",
    },
  );
  const json = (await response.json()) as RawResponse;
  if (!response.ok || !json.success) {
    throw d1Error(response.status, json);
  }
  const results = json.result?.[0]?.results;
  if (results && typeof results === "object" && "rows" in results && Array.isArray(results.rows)) {
    const columns = Array.isArray(results.columns) ? results.columns.map(String) : [];
    return { columns, rows: results.rows as unknown[][] };
  }
  return { columns: [] as string[], rows: [] as unknown[][] };
}

function cell(row: unknown, index: number, ...keys: string[]) {
  if (Array.isArray(row)) {
    const value = row[index];
    return value == null || value === "" ? null : String(value);
  }
  if (row && typeof row === "object") {
    const record = row as Record<string, unknown>;
    for (const key of keys) {
      const value = record[key];
      if (value != null && value !== "") {
        return String(value);
      }
    }
  }
  return null;
}

export async function ensureUploadGeoColumns() {
  const info = await d1Raw("PRAGMA table_info(posts)", []);
  const names = new Set(info.map((row) => cell(row, 1, "name")).filter(Boolean));
  for (const column of ["upload_ip", "upload_city", "upload_country"]) {
    if (!names.has(column)) {
      await d1Raw(`ALTER TABLE posts ADD COLUMN ${column} TEXT`, []);
    }
  }
}

export async function setPostGeo(
  id: string,
  geo: { ip: string; city: string | null; country: string | null },
) {
  await ensureUploadGeoColumns();
  await d1Raw("UPDATE posts SET upload_ip = ?, upload_city = ?, upload_country = ? WHERE id = ?", [
    geo.ip,
    geo.city,
    geo.country,
    id,
  ]);
}

export async function loadPostsGeo() {
  try {
    await ensureUploadGeoColumns();
    const rows = await d1Raw("SELECT id, upload_ip, upload_city, upload_country FROM posts", []);
    const map = new Map<string, { ip: string | null; city: string | null; country: string | null }>();
    for (const row of rows) {
      const id = cell(row, 0, "id");
      if (!id) {
        continue;
      }
      map.set(id, {
        ip: cell(row, 1, "upload_ip", "uploadIp"),
        city: cell(row, 2, "upload_city", "uploadCity"),
        country: cell(row, 3, "upload_country", "uploadCountry"),
      });
    }
    return map;
  } catch {
    return new Map<string, { ip: string | null; city: string | null; country: string | null }>();
  }
}

async function d1Raw(sql: string, params: unknown[]) {
  const account = env("CLOUDFLARE_ACCOUNT_ID");
  const databaseId = env("CLOUDFLARE_D1_DATABASE_ID");
  const token = env("CLOUDFLARE_API_TOKEN");
  if (!account || !databaseId || !token) {
    throw new Error("D1 env eksik: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID, CLOUDFLARE_API_TOKEN");
  }
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${databaseId}/raw`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sql, params }),
      cache: "no-store",
    },
  );
  const json = (await response.json()) as RawResponse;
  if (!response.ok || !json.success) {
    throw d1Error(response.status, json);
  }
  const results = json.result?.[0]?.results;
  if (results && typeof results === "object" && "rows" in results && Array.isArray(results.rows)) {
    return results.rows;
  }
  return [];
}

export async function pingD1() {
  await d1Raw("SELECT 1", []);
}

const ALBUM_SQL = [
  `CREATE TABLE IF NOT EXISTS albums (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS albums_userId_idx ON albums(user_id)`,
  `CREATE TABLE IF NOT EXISTS album_items (
    album_id TEXT NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
    post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (album_id, post_id)
  )`,
  `CREATE INDEX IF NOT EXISTS album_items_postId_idx ON album_items(post_id)`,
];

export async function ensureD1Schema() {
  const existing = await d1Raw(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'session'",
    [],
  );
  if (existing.length === 0) {
    const sql = readFileSync(join(process.cwd(), "drizzle", "0001_init.sql"), "utf8");
    const statements = sql
      .split(";")
      .map((part) => part.trim())
      .filter(Boolean);
    for (const statement of statements) {
      await d1Raw(statement, []);
    }
    return;
  }
  for (const statement of ALBUM_SQL) {
    try {
      await d1Raw(statement, []);
    } catch {
      /* tablo zaten varsa D1 hata verir */
    }
  }
  try {
    await d1Raw("ALTER TABLE posts ADD COLUMN tags TEXT", []);
  } catch {
    /* sütun zaten varsa D1 hata verir */
  }
  for (const statement of [
    "ALTER TABLE posts ADD COLUMN upload_ip TEXT",
    "ALTER TABLE posts ADD COLUMN upload_city TEXT",
    "ALTER TABLE posts ADD COLUMN upload_country TEXT",
    "ALTER TABLE posts ADD COLUMN view_once INTEGER DEFAULT 0",
    "ALTER TABLE posts ADD COLUMN viewed_at INTEGER",
  ]) {
    try {
      await d1Raw(statement, []);
    } catch {
      /* sütun zaten varsa D1 hata verir */
    }
  }
}

export function createD1Db(): SqliteRemoteDatabase<typeof schema> {
  const db = drizzle(
    async (sql, params, method) => {
      const rows = await d1Raw(sql, params);
      if (method === "get") {
        return { rows: rows[0] as unknown as unknown[] };
      }
      return { rows };
    },
    { schema, logger: false },
  );
  const run = async <T>(callback: (tx: typeof db) => Promise<T>) => callback(db);
  db.transaction = run as unknown as typeof db.transaction;
  return db;
}
