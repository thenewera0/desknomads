/**
 * Merged / duplicate articles → canonical article (301).
 *
 * The content engine used to publish a second (or third) copy of a topic with a
 * random slug suffix ("-doaj", "-bulj", …) whenever the slug already existed.
 * Those near-duplicates split rankings and look like scaled content to Google.
 * Each duplicate here is 301-redirected (next.config.ts) and kept out of the sitemap
 * and on-site listings (server-data.ts) so all signals consolidate on one URL.
 *
 * Keys and values are paths with a leading slash.
 */
export const mergeRedirects: Record<string, string> = {
  "/claude-code-vs-codex-cloud-ide-future": "/claude-code-vs-codex-cloud-ai-coding-frav",
  "/agentic-ide-superset-claude-code-vs-code": "/claude-code-vs-codex-cloud-ai-coding-frav",

  // Engine duplicates (random-suffix copies), consolidated 2026-11-29.
  "/how-to-use-chatgpt-for-free-unlimited-d0cy": "/how-to-use-chatgpt-for-free-unlimited",
  "/how-to-use-chatgpt-for-free-unlimited-doaj": "/how-to-use-chatgpt-for-free-unlimited",
  "/how-to-make-money-ai-videos-2026-beginners-guide-weil": "/how-to-make-money-ai-videos-2026-beginners-guide",
  "/how-to-make-money-online-in-india-for-students-d9te": "/how-to-make-money-online-in-india-for-students",
  "/ai-automation-small-businesses-2026-beginners-guide-e1c2": "/ai-automation-small-businesses-2026-beginners-guide",
  "/how-to-make-money-with-ai-with-no-experience-e7sw": "/how-to-make-money-with-ai-with-no-experience",
  "/remote-jobs-no-experience-no-phone-calls-2026": "/remote-jobs-no-experience-no-phone-calls",
  "/ai-agents-for-beginners-2026-guide-pkzg": "/ai-agents-for-beginners-2026-guide",
  "/how-to-use-chatgpt-to-make-money-on-youtube-bulj": "/how-to-use-chatgpt-to-make-money-on-youtube",
};

/** True when this article slug has been merged into another URL. */
export function isMergedSlug(slug: string): boolean {
  return `/${slug}` in mergeRedirects;
}
