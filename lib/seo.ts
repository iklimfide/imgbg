import type { Metadata } from "next";
import { FAQ_ITEMS } from "@/lib/faq";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, getSiteUrl } from "@/lib/site";

export const NO_INDEX: Metadata["robots"] = {
  index: false,
  follow: false,
  googleBot: { index: false, follow: false },
};

export function siteMetadata(): Metadata {
  const site = getSiteUrl();
  const logo = `${site}/logo.png`;
  const google = process.env.GOOGLE_SITE_VERIFICATION?.trim();

  return {
    metadataBase: new URL(site),
    title: {
      default: SITE_TITLE,
      template: `%s · ${SITE_NAME}`,
    },
    description: SITE_DESCRIPTION,
    applicationName: SITE_NAME,
    keywords: [
      "resim yükle",
      "görsel paylaş",
      "ücretsiz resim hosting",
      "kısa link",
      "video yükle",
      "ses kaydı paylaş",
      "imgbb alternatif",
      SITE_NAME,
    ],
    authors: [{ name: SITE_NAME, url: site }],
    creator: SITE_NAME,
    publisher: SITE_NAME,
    category: "technology",
    formatDetection: { email: false, address: false, telephone: false },
    icons: {
      icon: [{ url: "/icon.png", type: "image/png" }],
      apple: [{ url: "/apple-icon.png" }],
    },
    openGraph: {
      type: "website",
      locale: "tr_TR",
      url: site,
      siteName: SITE_NAME,
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [{ url: logo, alt: SITE_NAME }],
    },
    twitter: {
      card: "summary",
      title: SITE_TITLE,
      description: SITE_DESCRIPTION,
      images: [logo],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
    ...(google ? { verification: { google } } : {}),
  };
}

export function homeJsonLd() {
  const site = getSiteUrl();
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        name: SITE_NAME,
        url: site,
        description: SITE_DESCRIPTION,
        inLanguage: "tr",
      },
      {
        "@type": "WebApplication",
        name: SITE_NAME,
        url: site,
        applicationCategory: "MultimediaApplication",
        operatingSystem: "Web",
        offers: { "@type": "Offer", price: "0", priceCurrency: "TRY" },
        description: SITE_DESCRIPTION,
        inLanguage: "tr",
      },
      {
        "@type": "FAQPage",
        mainEntity: FAQ_ITEMS.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };
}
