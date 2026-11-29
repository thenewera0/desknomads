/**
 * Web-story sitemap — intentionally empty.
 *
 * Every /stories/{slug} page sets rel=canonical to its source article, so
 * listing them here sent Google ~270 non-canonical URLs ("Alternate page with
 * proper canonical tag") and diluted crawl budget on a small site. The route is
 * kept (returning a valid, empty urlset) because it may already be submitted in
 * Search Console. Remove it from GSC, then this file can be deleted.
 */
export const dynamic = "force-static";

export function GET() {
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
</urlset>`,
    {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, s-maxage=86400",
      },
    }
  );
}
