/**
 * Crawlers that cost server CPU but send no visitors: AI-training scrapers,
 * SEO-tool crawlers and aggressive data harvesters. They are disallowed in
 * robots.txt and, because several ignore robots.txt, redirected to robots.txt
 * by a next.config.ts redirect (evaluated by Vercel's router, no function).
 *
 * NOT listed (they send real traffic): Googlebot, Bingbot, Applebot,
 * DuckDuckBot, YandexBot, OAI-SearchBot, ChatGPT-User, PerplexityBot,
 * Perplexity-User, social link previewers.
 */
export const BLOCKED_BOTS = [
  "Bytespider",
  "meta-externalagent",
  "GPTBot",
  "ClaudeBot",
  "anthropic-ai",
  "CCBot",
  "cohere-ai",
  "cohere-training-data-crawler",
  "Diffbot",
  "Amazonbot",
  "ImagesiftBot",
  "omgili",
  "AhrefsBot",
  "SemrushBot",
  "MJ12bot",
  "DotBot",
  "PetalBot",
  "DataForSeoBot",
  "BLEXBot",
  "Barkrowler",
  "serpstatbot",
  "SeznamBot",
  "AwarioBot",
] as const;

/** Anchored user-agent pattern for next.config `has` conditions (matched as ^…$). */
export const BLOCKED_UA_PATTERN = `.*(?:${BLOCKED_BOTS.join("|")}).*`;

const BLOCKED_RE = new RegExp(BLOCKED_BOTS.join("|"), "i");

export function isBlockedBot(userAgent: string | null): boolean {
  return !!userAgent && BLOCKED_RE.test(userAgent);
}
