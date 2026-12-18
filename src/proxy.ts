import { NextRequest, NextResponse } from "next/server";

/**
 * Blogger label archives: /search/label/Name → /category/slug (301).
 *
 * This is the ONLY thing proxy.ts does. In Next 16 the proxy runs as a Node.js
 * Vercel Function on every request its matcher covers — before the CDN cache —
 * so it must never match normal pages. Every other redirect (legacy domain,
 * apex → www, Blogger posts/pages/feeds, merged articles, scraper bots) lives
 * in next.config.ts `redirects()`, which Vercel's router evaluates for free.
 * Label names need case-insensitive alias mapping, which config redirects
 * can't express, and these URLs are rare.
 */


// Blogger label → our category slug (handles name mismatches)
const labelAliases: Record<string, string> = {
  "side hustle": "side-hustles",
  "side hustles": "side-hustles",
  "ai tool": "ai-tools",
  "ai tools": "ai-tools",
  "remote job": "remote-jobs",
  "remote jobs": "remote-jobs",
  "work from home": "work-from-home",
  "passive income": "passive-income",
  productivity: "productivity",
  automation: "automation",
  freelancing: "freelancing",
  freelance: "freelancing",
  "digital products": "digital-products",
  startups: "startups",
  "online income": "online-income",
  "future careers": "future-careers",
  chatgpt: "chatgpt",
  claude: "claude",
  gemini: "gemini",
  "ai agents": "ai-agents",
};

function categoryFromLabel(raw: string): string {
  const decoded = decodeURIComponent(raw).replace(/\+/g, " ").trim();
  const key = decoded.toLowerCase();
  return (
    labelAliases[key] ||
    decoded.toLowerCase().replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-")
  );
}

export function proxy(request: NextRequest) {
  const label = request.nextUrl.pathname.replace(/^\/search\/label\//, "").replace(/\/$/, "");
  const target = label && label !== request.nextUrl.pathname ? `/category/${categoryFromLabel(label)}` : "/";
  return NextResponse.redirect(new URL(target, "https://www.desknomads.store"), 301);
}

export const config = {
  matcher: ["/search/label/:path*"],
};
