import type { MetadataRoute } from "next";
import { getSiteUrl, PERLA_PATH } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  const site = getSiteUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [PERLA_PATH, `${PERLA_PATH}/`, "/profil", "/profil/", "/api/", "/giris", "/kayit"],
      },
    ],
    sitemap: `${site}/sitemap.xml`,
    host: site,
  };
}
