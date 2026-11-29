import { getPublishedSlugs, getToolSlugs } from "@/lib/firebase/server-data";
import { getSiteUrl } from "@/lib/utils";

/**
 * XML sitemap as a plain Route Handler.
 *
 * This used to be the `app/sitemap.ts` metadata route with `revalidate = 3600`,
 * but on Next 16 + Vercel it never regenerated: the live sitemap stayed frozen
 * at the last deploy, so every article published after a deploy was missing
 * and Google never discovered it. Rendering per request and letting the Vercel
 * CDN cache it for an hour (s-maxage) keeps it fresh and cheap.
 */
export const dynamic = "force-dynamic";

type Entry = { url: string; lastModified: string; changeFrequency: string; priority: number };

const STATIC_PAGES: [path: string, freq: string, priority: number][] = [
  ["", "daily", 1.0],
  ["/tools", "daily", 0.9],
  ["/open-source", "weekly", 0.8],
  ["/trending", "daily", 0.8],
  ["/newsletter", "monthly", 0.5],
  ["/about", "monthly", 0.5],
  ["/contact", "monthly", 0.4],
  ["/submit-tool", "monthly", 0.4],
  ["/advertise", "monthly", 0.4],
  ["/privacy", "yearly", 0.2],
  ["/terms", "yearly", 0.2],
  ["/disclaimer", "yearly", 0.2],
];

const CATEGORIES = [
  "ai-tools", "chatgpt", "gemini", "claude", "ai-agents", "remote-jobs",
  "work-from-home", "freelancing", "side-hustles", "passive-income",
  "productivity", "automation", "digital-business", "saas", "startups",
  "future-careers", "online-income", "digital-products",
];

const xmlEscape = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function safeIso(v: string): string {
  const d = new Date(v);
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export async function GET() {
  const siteUrl = getSiteUrl();
  const now = new Date().toISOString();

  const [articles, tools] = await Promise.all([
    getPublishedSlugs().catch((err) => {
      console.error("Sitemap article fetch failed:", err);
      return [] as { slug: string; updatedAt: string }[];
    }),
    getToolSlugs().catch((err) => {
      console.error("Sitemap tool fetch failed:", err);
      return [] as string[];
    }),
  ]);

  // Newest article date drives the lastmod of listing pages, so Google sees
  // the homepage/categories change when new content is published.
  const newest = articles.reduce((m, a) => (a.updatedAt > m ? a.updatedAt : m), "");
  const listingLastMod = newest ? safeIso(newest) : now;

  const entries: Entry[] = [
    ...STATIC_PAGES.map(([path, changeFrequency, priority]) => ({
      url: `${siteUrl}${path}`,
      lastModified: priority >= 0.8 ? listingLastMod : "",
      changeFrequency,
      priority,
    })),
    ...CATEGORIES.map((slug) => ({
      url: `${siteUrl}/category/${slug}`,
      lastModified: listingLastMod,
      changeFrequency: "daily",
      priority: 0.7,
    })),
    ...articles
      .filter((a) => a.slug)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((a) => ({
        url: `${siteUrl}/${a.slug}`,
        lastModified: safeIso(a.updatedAt),
        changeFrequency: "weekly",
        priority: 0.8,
      })),
    ...tools.map((slug) => ({
      url: `${siteUrl}/tools/${slug}`,
      lastModified: "",
      changeFrequency: "monthly",
      priority: 0.5,
    })),
  ];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries
  .map(
    (e) => `<url>
<loc>${xmlEscape(e.url)}</loc>${e.lastModified ? `\n<lastmod>${e.lastModified}</lastmod>` : ""}
<changefreq>${e.changeFrequency}</changefreq>
<priority>${e.priority.toFixed(1)}</priority>
</url>`
  )
  .join("\n")}
</urlset>`;

  return new Response(body, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // Fresh within an hour of a publish; CDN absorbs crawler traffic.
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
