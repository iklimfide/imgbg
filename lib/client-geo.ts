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

function stripMappedV4(ip: string) {
  return ip.replace(/^::ffff:/i, "");
}

function hops(value: string | null) {
  return (value ?? "")
    .split(",")
    .map((part) => stripMappedV4(part.trim()))
    .filter((part) => part && part !== "unknown");
}

function isPublicIp(ip: string) {
  if (!ip || ip === "::1" || ip === "127.0.0.1" || ip === "localhost") {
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

function isEdgeIp(ip: string) {
  const lower = ip.toLowerCase();
  if (
    lower.startsWith("104.16.") ||
    lower.startsWith("104.17.") ||
    lower.startsWith("104.18.") ||
    lower.startsWith("104.19.") ||
    lower.startsWith("104.20.") ||
    lower.startsWith("104.21.") ||
    lower.startsWith("104.22.") ||
    lower.startsWith("104.23.") ||
    lower.startsWith("104.24.") ||
    lower.startsWith("104.25.") ||
    lower.startsWith("104.26.") ||
    lower.startsWith("104.27.") ||
    lower.startsWith("172.64.") ||
    lower.startsWith("172.65.") ||
    lower.startsWith("172.66.") ||
    lower.startsWith("172.67.") ||
    lower.startsWith("162.158.") ||
    lower.startsWith("173.245.") ||
    lower.startsWith("108.162.") ||
    lower.startsWith("141.101.") ||
    lower.startsWith("188.114.") ||
    lower.startsWith("190.93.") ||
    lower.startsWith("197.234.") ||
    lower.startsWith("198.41.") ||
    lower.startsWith("76.76.")
  ) {
    return true;
  }
  return (
    lower.startsWith("2400:cb00") ||
    lower.startsWith("2606:4700") ||
    lower.startsWith("2803:f800") ||
    lower.startsWith("2a06:98c0") ||
    lower.startsWith("2c0f:f248")
  );
}

export function clientIpFromHeaders(headers: Headers) {
  const candidates = [
    ...hops(headers.get("cf-connecting-ip")),
    ...hops(headers.get("true-client-ip")),
    ...hops(headers.get("x-forwarded-for")),
    ...hops(headers.get("x-real-ip")),
    ...hops(headers.get("x-vercel-forwarded-for")),
  ];
  const visitor = candidates.find((ip) => isPublicIp(ip) && !isEdgeIp(ip));
  if (visitor) {
    return visitor;
  }
  return candidates.find((ip) => isPublicIp(ip)) ?? candidates[0] ?? "127.0.0.1";
}

function cityFromCloudflare(headers: Headers) {
  const city = decodeHeader(headers.get("cf-ipcity"));
  const country = decodeHeader(headers.get("cf-ipcountry"));
  return {
    city: city || null,
    country: country && country !== "XX" && country !== "T1" ? country.toUpperCase() : null,
  };
}

async function lookupCity(ip: string): Promise<{ city: string | null; country: string | null }> {
  if (!isPublicIp(ip) || isEdgeIp(ip)) {
    return { city: null, country: null };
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
  const cloudflare = cityFromCloudflare(headers);
  if (!isPublicIp(ip)) {
    return { ip, city: cloudflare.city ?? "yerel", country: cloudflare.country };
  }
  if (cloudflare.city) {
    return { ip, city: cloudflare.city, country: cloudflare.country };
  }
  const looked = await lookupCity(ip);
  return {
    ip,
    city: looked.city,
    country: looked.country ?? cloudflare.country,
  };
}
