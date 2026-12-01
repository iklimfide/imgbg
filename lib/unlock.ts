import { createHmac } from "node:crypto";
import { cookies } from "next/headers";

function secret() {
  return process.env.BETTER_AUTH_SECRET ?? "kisapaylas";
}

export function cookieName(kod: string) {
  return `unlock_${kod}`;
}

export function makeUnlockToken(kod: string) {
  const exp = Date.now() + 12 * 60 * 60 * 1000;
  const sig = createHmac("sha256", secret()).update(`${kod}:${exp}`).digest("hex");
  return `${exp}.${sig}`;
}

export function isUnlockTokenValid(kod: string, token: string | undefined) {
  if (!token) {
    return false;
  }
  const [expRaw, sig] = token.split(".");
  const exp = Number(expRaw);
  if (!exp || !sig || Date.now() > exp) {
    return false;
  }
  const expected = createHmac("sha256", secret()).update(`${kod}:${exp}`).digest("hex");
  return sig === expected;
}

export async function hasUnlocked(kod: string) {
  const store = await cookies();
  return isUnlockTokenValid(kod, store.get(cookieName(kod))?.value);
}

export function makeDeleteToken(kod: string) {
  return createHmac("sha256", secret()).update(`delete:${kod}`).digest("hex");
}

export function isDeleteTokenValid(kod: string, token: string | undefined) {
  if (!token) {
    return false;
  }
  return token === makeDeleteToken(kod);
}

type PutGrant = {
  kod: string;
  r2Key: string;
  mime: string;
  maxBytes: number;
  exp: number;
};

export function makePutToken(input: Omit<PutGrant, "exp">) {
  const exp = Date.now() + 15 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ ...input, exp }), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret()).update(`put:${payload}`).digest("hex");
  return `${payload}.${sig}`;
}

export function readPutToken(token: string | undefined): PutGrant | null {
  if (!token) {
    return null;
  }
  const dot = token.indexOf(".");
  if (dot < 1) {
    return null;
  }
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", secret()).update(`put:${payload}`).digest("hex");
  if (!sig || sig !== expected) {
    return null;
  }
  try {
    const grant = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as PutGrant;
    if (!grant?.kod || !grant.r2Key || !grant.mime || !grant.exp || Date.now() > grant.exp) {
      return null;
    }
    if (!Number.isFinite(grant.maxBytes) || grant.maxBytes < 1) {
      return null;
    }
    return grant;
  } catch {
    return null;
  }
}
