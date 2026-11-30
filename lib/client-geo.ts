type ClientGeo = {
  ip: string;
  city: string | null;
  country: string | null;
};

function decodeHeader(value: string | null) {
  if (!value) {
    return "";
  }
  try {
    return decodeURIComponent(value.replace(/\+/g, " ")).trim();
  } catch {
    return value.trim();
  }
}

function firstHop(value: string | null) {
  return value?.split(",")[0]?.trim() ?? "";
}

function stripMappedV4(ip: string) {
  return ip.replace(/^::ffff:/i, "");
}

export function clientIpFromHeaders(headers: Headers) {
  const raw =
    firstHop(headers.get("cf-connecting-ip")) ||
    firstHop(headers.get("true-client-ip")) ||
    firstHop(headers.get("x-vercel-forwarded-for")) ||
    firstHop(headers.get("x-real-ip")) ||
    firstHop(headers.get("x-forwarded-for"));
  const ip = stripMappedV4(raw);
  if (!ip || ip === "unknown") {
    return "127.0.0.1";
  }
  return ip;
}

function isPublicIp(ip: string) {
  if (ip === "::1" || ip === "127.0.0.1" || ip === "localhost") {
    return false;
  }
  if (ip.startsWith("10.") || ip.startsWith("192.168.") || ip.startsWith("127.")) {
    return false;
  }
  const match = /^172\.(\d+)\./.exec(ip);
  if (match) {
    const second = Number(match[1]);
    if (second >= 16 && second <= 31) {
      return false;
    }
  }
  if (ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80")) {
    return false;
  }
  return true;
}

function cityFromHeaders(headers: Headers) {
  const city = decodeHeader(headers.get("x-vercel-ip-city") || headers.get("cf-ipcity"));
  const country = decodeHeader(headers.get("x-vercel-ip-country") || headers.get("cf-ipcountry"));
  return {
    city: city || null,
    country: country ? country.toUpperCase() : null,
  };
}

async function lookupCity(ip: string): Promise<{ city: string | null; country: string | null }> {
  if (!isPublicIp(ip)) {
    return { city: "yerel", country: null };
  }
  try {
    const response = await fetch(`https://ipapi.co/${encodeURIComponent(ip)}/json/`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) {
      return { city: null, country: null };
    }
    const data = (await response.json()) as { city?: string; country_code?: string; error?: boolean };
    if (data.error) {
      return { city: null, country: null };
    }
    return {
      city: data.city?.trim() || null,
      country: data.country_code?.trim().toUpperCase() || null,
    };
  } catch {
    return { city: null, country: null };
  }
}

export async function resolveClientGeo(headers: Headers): Promise<ClientGeo> {
  const ip = clientIpFromHeaders(headers);
  const fromHeaders = cityFromHeaders(headers);
  if (!isPublicIp(ip)) {
    return { ip, city: fromHeaders.city ?? "yerel", country: fromHeaders.country };
  }
  if (fromHeaders.city) {
    return { ip, city: fromHeaders.city, country: fromHeaders.country };
  }
  const looked = await lookupCity(ip);
  return {
    ip,
    city: looked.city,
    country: looked.country ?? fromHeaders.country,
  };
}
