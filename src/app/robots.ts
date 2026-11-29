import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/utils";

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
      // Explicitly optimize permissions for AI search engines, agents, and answer engines (AEO / GEO)
      {
        userAgent: [
          "GPTBot",
          "OAI-SearchBot",
          "ChatGPT-User",
          "PerplexityBot",
          "ClaudeBot",
          "anthropic-ai",
          "Google-Extended",
          "Applebot-Extended",
          "Applebot",
          "cohere-ai",
          "Bytespider",
          "meta-externalagent",
        ],
        allow: "/",
        disallow: ["/admin/", "/api/"],
      },
    ],
    // Web stories canonicalize to their articles, so they are not listed.
    sitemap: [`${siteUrl}/sitemap.xml`],
    host: siteUrl,
  };
}
