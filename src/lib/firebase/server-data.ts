/**
 * Server-side published-content reads via the Firebase Admin SDK.
 * Used by public Server Components (article page, sitemap, RSS feed).
 */
import { unstable_cache } from "next/cache";
import { adminDb } from "./admin";
import { Timestamp, type DocumentData } from "firebase-admin/firestore";
import type { Article, Author, Category, Tool } from "@/types";
import { isMergedSlug } from "@/lib/merge-redirects";

function tsToIso(v: unknown): string | null {
  if (v instanceof Timestamp) return v.toDate().toISOString();
  if (typeof v === "string") return v;
  return null;
}

/**
 * Articles below this word count are treated as "thin": excluded from the
 * sitemap and on-site listings and marked <meta robots noindex>. This keeps
 * low-value stubs (old short migrated posts, articles that generated short)
 * from dragging down the site's overall quality signal for search + AdSense.
 * The pages stay live (direct URLs / redirects still resolve) — they're just
 * not surfaced or indexed. Reversible: raise a stub past the threshold and it
 * automatically re-enters listings and the sitemap.
 */
export const MIN_INDEXABLE_WORDS = 700;

/** Effective word count from the stored field, falling back to the HTML body. */
export function articleWordCount(d: { wordCount?: number; content?: string }): number {
  if (d.wordCount && d.wordCount > 0) return d.wordCount;
  return d.content ? d.content.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length : 0;
}

/** True when an article is substantial enough to index + surface. */
export function isIndexable(a: { wordCount?: number; content?: string; slug?: string }): boolean {
  // Duplicates merged into another URL (301) must never be surfaced or listed.
  if (a.slug && isMergedSlug(a.slug)) return false;
  return articleWordCount(a) >= MIN_INDEXABLE_WORDS;
}

function docToArticle(id: string, d: DocumentData): Article {
  return {
    id,
    title: d.title || "",
    slug: d.slug || "",
    excerpt: d.excerpt || "",
    content: d.content || "",
    contentJson: d.contentJson || {},
    featuredImage: d.featuredImage || "",
    authorId: d.authorId || "",
    categoryId: d.categoryId || "",
    status: d.status || "draft",
    publishedAt: tsToIso(d.publishedAt),
    scheduledAt: tsToIso(d.scheduledAt),
    readingTime: d.readingTime || 0,
    wordCount: articleWordCount(d),
    seoTitle: d.seoTitle || "",
    seoDescription: d.seoDescription || "",
    canonicalUrl: d.canonicalUrl || "",
    ogImage: d.ogImage || "",
    tags: d.tags || [],
    faqs: d.faqs || [],
    toc: d.toc || [],
    internalLinks: d.internalLinks || [],
    seoScore: d.seoScore || 0,
    readabilityScore: d.readabilityScore || 0,
    views: d.views || 0,
    isFeatured: d.isFeatured || false,
    isTrending: d.isTrending || false,
    bloggerOriginalUrl: d.bloggerOriginalUrl || "",
    createdAt: tsToIso(d.createdAt) || new Date().toISOString(),
    updatedAt: tsToIso(d.updatedAt) || new Date().toISOString(),
  };
}

async function hydrate(article: Article): Promise<Article> {
  const [authorSnap, categorySnap] = await Promise.all([
    article.authorId ? adminDb.collection("authors").doc(article.authorId).get() : Promise.resolve(null),
    article.categoryId ? adminDb.collection("categories").doc(article.categoryId).get() : Promise.resolve(null),
  ]);
  if (authorSnap?.exists) article.author = { id: authorSnap.id, ...authorSnap.data() } as Author;
  if (categorySnap?.exists) article.category = { id: categorySnap.id, ...categorySnap.data() } as Category;
  return article;
}

// ─── Cached listing data ────────────────────────────────────────
// Listing widgets (homepage, related articles, categories, tags, sitemap,
// feed…) used to read EVERY published article in full — ~9.5 MB and ~3 s of
// Firestore + JSON work per render, on every page. That was the bulk of the
// site's Vercel CPU. Listings now read only card fields (~0.3 MB, ~0.2 s) and
// share one result across requests via the Next data cache (1 h).

/** Fields a card/listing/sitemap needs — never the article body. */
const LIST_FIELDS = [
  "title", "slug", "excerpt", "featuredImage", "authorId", "categoryId", "status",
  "publishedAt", "readingTime", "wordCount", "seoTitle", "seoDescription", "tags",
  "views", "isFeatured", "isTrending", "createdAt", "updatedAt",
] as const;

// A page's ISR lifetime is capped by the shortest cache it reads, so article
// pages (1 day) must read the daily copy or they'd regenerate every hour.
const HOUR = 3600;
const DAY = 86400;
export type ListFreshness = "hour" | "day";

/**
 * unstable_cache needs the Next runtime; standalone scripts (tsx) don't have
 * it, so fall back to calling the loader directly there.
 */
function cached<T>(loader: () => Promise<T>, key: string, ttl: number): () => Promise<T> {
  const fn = unstable_cache(loader, [key], { revalidate: ttl, tags: [key.split(":")[0]] });
  return async () => {
    try {
      return await fn();
    } catch (err) {
      if (/incrementalCache|static generation store/i.test(String(err))) return loader();
      throw err;
    }
  };
}

async function loadArticleList(): Promise<Article[]> {
  const snap = await adminDb
    .collection("articles")
    .where("status", "==", "published")
    .select(...LIST_FIELDS)
    .get();
  return snap.docs
    .map((d) => docToArticle(d.id, d.data()))
    .filter(isIndexable) // hide thin stubs + merged duplicates from all listings
    .sort((a, b) => (b.publishedAt || b.createdAt).localeCompare(a.publishedAt || a.createdAt));
}

const articleLists: Record<ListFreshness, () => Promise<Article[]>> = {
  hour: cached(loadArticleList, "articles:list-v1", HOUR),
  day: cached(loadArticleList, "articles:list-daily-v1", DAY),
};
const getArticleList = (freshness: ListFreshness = "hour") => articleLists[freshness]();

const getCategoryList = cached(async (): Promise<Category[]> => {
  const snap = await adminDb.collection("categories").get();
  return snap.docs.map((d) => {
    const x = d.data();
    return { id: d.id, ...x, createdAt: tsToIso(x.createdAt) || "" } as Category;
  });
}, "categories:list-v2", DAY); // categories almost never change

const getToolList = cached(async (): Promise<Tool[]> => {
  const snap = await adminDb.collection("tools").where("status", "==", "approved").get();
  return snap.docs.map((d) => docToTool(d.id, d.data()));
}, "tools:list-v1", HOUR);

export async function getPublishedArticleBySlug(slug: string): Promise<Article | null> {
  // Single-field equality (auto-indexed); status enforced in memory to avoid
  // requiring a composite index.
  const snap = await adminDb.collection("articles").where("slug", "==", slug).limit(2).get();
  const match = snap.docs.find((d) => d.data().status === "published");
  if (!match) return null;
  return hydrate(docToArticle(match.id, match.data()));
}

/** Published, indexable articles WITHOUT bodies (content is ""), newest first. */
export async function getPublishedArticles(limitCount = 1000, freshness: ListFreshness = "hour"): Promise<Article[]> {
  return (await getArticleList(freshness)).slice(0, limitCount);
}

/** Published articles with their category attached (for listing widgets). */
export async function getPublishedArticlesWithCategory(
  opts: { limit?: number; categorySlug?: string; trendingOnly?: boolean; freshness?: ListFreshness } = {}
): Promise<Article[]> {
  const [articles, categories] = await Promise.all([getPublishedArticles(500, opts.freshness), getCategoryList()]);
  const catById = new Map(categories.map((c) => [c.id, c]));
  const catBySlug = new Map(categories.map((c) => [c.slug || "", c]));

  // Copy: the cached list is shared between requests and must not be mutated.
  let result = articles.map((a) => ({ ...a, category: catById.get(a.categoryId) }));

  if (opts.categorySlug) {
    const cat = catBySlug.get(opts.categorySlug);
    result = result.filter((a) => a.categoryId === cat?.id);
  }
  if (opts.trendingOnly) {
    const trending = result.filter((a) => a.isTrending);
    if (trending.length >= 3) result = trending;
    else result = [...result].sort((a, b) => b.views - a.views);
  }
  return opts.limit ? result.slice(0, opts.limit) : result;
}

/** Lightweight article "cards" for listing widgets (heavy HTML stripped). */
export async function getArticleCards(
  opts: { limit?: number; categorySlug?: string; trendingOnly?: boolean; freshness?: ListFreshness } = {}
): Promise<Article[]> {
  const articles = await getPublishedArticlesWithCategory(opts);
  // Cards are serialized into the page payload for client components; strip
  // every per-article field a card never renders (the homepage ships 100 cards).
  return articles.map((a) => ({
    ...a,
    content: "",
    contentJson: {},
    faqs: [],
    toc: [],
    internalLinks: [],
    bloggerOriginalUrl: "",
  }));
}

/** Approved directory tools, featured first. */
// Map a Firestore tool doc to a plain Tool (no Timestamps) for Server/Client Components.
function docToTool(id: string, t: DocumentData): Tool {
  return {
    id,
    name: t.name || "",
    slug: t.slug || "",
    description: t.description || "",
    longDescription: t.longDescription || "",
    url: t.url || "",
    logoUrl: t.logoUrl || "",
    screenshotUrl: t.screenshotUrl || "",
    category: t.category || "AI Tools",
    pricing: t.pricing || "freemium",
    tags: t.tags || [],
    rating: t.rating || 0,
    isFeatured: !!t.isFeatured,
    isVerified: !!t.isVerified,
    status: t.status || "approved",
    createdAt: tsToIso(t.createdAt) || "",
  } as Tool;
}

export async function getApprovedTools(limit = 50): Promise<Tool[]> {
  const tools = [...(await getToolList())];
  tools.sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured) || (b.rating || 0) - (a.rating || 0));
  return tools.slice(0, limit);
}

/** A single approved tool by slug (for the tool detail page). */
export async function getToolBySlug(slug: string): Promise<Tool | null> {
  const snap = await adminDb.collection("tools").where("slug", "==", slug).limit(2).get();
  const match = snap.docs.find((d) => (d.data().status || "approved") === "approved");
  return match ? docToTool(match.id, match.data()) : null;
}

/** Slugs of all approved tools (for the sitemap). */
export async function getToolSlugs(): Promise<string[]> {
  return (await getToolList()).map((t) => t.slug).filter(Boolean);
}

export async function getAuthorBySlugServer(slug: string): Promise<Author | null> {
  const snap = await adminDb.collection("authors").where("slug", "==", slug).limit(1).get();
  if (snap.empty) return null;
  const d = snap.docs[0];
  const data = d.data();
  return { id: d.id, ...data, createdAt: tsToIso(data.createdAt) || "" } as Author;
}

export async function getArticleCardsByAuthor(authorId: string, limit = 24): Promise<Article[]> {
  const all = await getArticleCards({ limit: 500, freshness: "day" });
  return all.filter((a) => a.authorId === authorId).slice(0, limit);
}

// Must match the tag-link transform used on the article page (lowercase, spaces→hyphens).
const tagSlugify = (t: string) => t.toLowerCase().trim().replace(/\s+/g, "-");

export async function getArticleCardsByTag(tagSlug: string, limit = 30): Promise<Article[]> {
  const all = await getArticleCards({ limit: 500, freshness: "day" });
  return all.filter((a) => (a.tags || []).some((t) => tagSlugify(t) === tagSlug)).slice(0, limit);
}

export async function getPublishedSlugs(): Promise<{ slug: string; updatedAt: string }[]> {
  // Same cached, body-free list (thin stubs and merged duplicates already excluded).
  return (await getArticleList()).map((a) => ({ slug: a.slug, updatedAt: a.updatedAt }));
}
