/**
 * In-article ad placeholders.
 *
 * The site moved from AdSense/Adsterra to the Adcash Autotag (one script in the root layout
 * that places ads itself), so articles no longer carry ad markup. Older
 * articles still contain AdSense `<div class="dn-in-article-ad">` blocks;
 * they are stripped at render time and whenever an article is rewritten.
 */
const AD_BLOCK_RE = /<div class="dn-in-article-ad"[^>]*>\s*<ins class="adsbygoogle"[^>]*>\s*<\/ins>\s*<\/div>/g;

/** Remove legacy AdSense in-article placeholders from article HTML. */
export function stripAdPlaceholders(html: string): string {
  return html.includes("dn-in-article-ad") ? html.replace(AD_BLOCK_RE, "") : html;
}

/**
 * Kept for the engine/scripts that call it: now only strips legacy
 * placeholders instead of adding new ones.
 */
export function injectAdPlaceholders(html: string): string {
  return stripAdPlaceholders(html);
}
