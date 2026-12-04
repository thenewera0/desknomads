import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/utils";
import { BLOCKED_BOTS } from "@/lib/blocked-bots";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Never block /_next/: it serves the CSS/JS Google needs to render pages
        // and /_next/image, which serves every article image. Blocking it made
        // Google see unstyled, image-less pages.
        disallow: ["/admin/", "/api/"],
      },
      // AI search/answer engines that send referral visitors.
      {
        userAgent: ["OAI-SearchBot", "ChatGPT-User", "PerplexityBot", "Perplexity-User", "Applebot"],
        allow: "/",
        disallow: ["/admin/", "/api/"],
      },
      // Training scrapers + SEO-tool crawlers: CPU cost, no visitors.
      // (Also refused with a 403 in proxy.ts, since some ignore robots.txt.)
      { userAgent: [...BLOCKED_BOTS, "Google-Extended", "Applebot-Extended"], disallow: "/" },
    ],
    // Web stories canonicalize to their articles, so they are not listed.
    sitemap: [`${siteUrl}/sitemap.xml`],
    host: siteUrl,
  };
}
