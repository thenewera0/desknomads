/**
 * Autonomous Content Refresh — improves articles Google already shows.
 *
 * For a young site, the cheapest traffic is in pages already ranking on pages
 * 1-4 (avg position ~4-40): Google has judged them relevant, they just aren't
 * good enough to win clicks yet. For each such page we:
 *
 *   1. Pull the REAL queries it appears for (Search Console, per page).
 *   2. Re-research around the top query (SERP coverage + user experiences).
 *   3. Re-plan and rewrite it to fully answer those queries.
 *   4. Run the editorial gate + fact-check, and only replace the live article
 *      if the new version scores higher than the current one.
 *
 * Slug, featured image, author and publish date are kept; updatedAt moves so
 * the sitemap/IndexNow signal a fresh version.
 */
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { isMergedSlug } from "@/lib/merge-redirects";
import { REFRESH, QUALITY_GATE } from "./config";
import { querySearchAnalytics, defaultWindow } from "./search-console";
import { gatherResearch } from "./research";
import { createContentPlan } from "./planner";
import { generateArticle, countWords } from "./writer";
import { editorialPass, reviewArticle } from "./editor";
import { factCheck } from "./factcheck";
import { ensureHeadingIds, extractToc, computeSeoScore, computeReadabilityScore, canonicalFor } from "./seo";
import { insertInternalLinks } from "./internal-links";
import { injectAdPlaceholders } from "./ads";
import { getLinkableArticles, getEngineSettings, logGeneration } from "./store";
import { submitToIndexNow } from "../seo/indexnow";

async function log(status: "success" | "error" | "warning" | "info", message: string, articleId?: string) {
  try {
    await logGeneration({ stage: "refresh", status, message, ...(articleId ? { articleId } : {}) });
  } catch {
    /* logging must never break the run */
  }
  console.log(`[engine:refresh] ${status.toUpperCase()} — ${message}`);
}

interface Candidate {
  id: string;
  slug: string;
  url: string;
  impressions: number;
  position: number;
}

const tsMs = (v: unknown): number => {
  if (v && typeof (v as { toMillis?: () => number }).toMillis === "function") return (v as { toMillis: () => number }).toMillis();
  if (typeof v === "string") return Date.parse(v) || 0;
  return 0;
};

/** Pages in the "striking distance" band, best opportunities first. */
export async function findCandidates(limit: number): Promise<Candidate[]> {
  const window = defaultWindow(90);
  const rows = await querySearchAnalytics({ ...window, dimensions: ["page"], rowLimit: 1000 });

  const pages = rows
    .map((r) => {
      const url = r.keys?.[0] || "";
      let slug = "";
      try {
        slug = new URL(url).pathname.replace(/^\/+|\/+$/g, "");
      } catch {
        /* ignore */
      }
      return { url, slug, impressions: r.impressions || 0, position: r.position || 0 };
    })
    // Article URLs only (no /category/, /tools/, homepage), not merged duplicates.
    .filter((p) => p.slug && !p.slug.includes("/") && !isMergedSlug(p.slug))
    .filter(
      (p) =>
        p.impressions >= REFRESH.minImpressions &&
        p.position >= REFRESH.minPosition &&
        p.position <= REFRESH.maxPosition
    )
    // Page-1/2 positions are worth more: they're closest to real clicks.
    .sort((a, b) => b.impressions * (b.position <= 15 ? 2 : 1) - a.impressions * (a.position <= 15 ? 2 : 1));

  const cutoff = Date.now() - REFRESH.cooldownDays * 86400_000;
  const out: Candidate[] = [];
  for (const p of pages) {
    if (out.length >= limit) break;
    const snap = await adminDb.collection("articles").where("slug", "==", p.slug).limit(1).get();
    const doc = snap.docs[0];
    if (!doc) continue;
    const d = doc.data();
    if (d.status !== "published") continue;
    if (d.bloggerOriginalUrl) continue; // imported Blogger posts are left as written
    if (Math.max(tsMs(d.lastRefreshedAt), tsMs(d.updatedAt)) > cutoff) continue;
    out.push({ id: doc.id, slug: p.slug, url: p.url, impressions: p.impressions, position: p.position });
  }
  return out;
}

async function refreshOne(c: Candidate, minFactCheckConfidence: number): Promise<"updated" | "kept"> {
  const ref = adminDb.collection("articles").doc(c.id);
  const d = (await ref.get()).data()!;
  const catSnap = d.categoryId ? await adminDb.collection("categories").doc(d.categoryId).get() : null;
  const category = (catSnap?.exists && (catSnap.data()!.name as string)) || "AI Tools";

  // 1. Real queries this page appears for.
  const window = defaultWindow(90);
  const queryRows = await querySearchAnalytics({ ...window, dimensions: ["query"], page: c.url, rowLimit: 25 });
  const queries = queryRows
    .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
    .map((r) => r.keys?.[0] || "")
    .filter(Boolean);
  const primaryKeyword = queries[0] || (d.tags && d.tags[0]) || d.title;

  // 2-3. Research + plan around those queries (slug is fixed).
  const research = await gatherResearch(d.title, primaryKeyword);
  const plan = await createContentPlan(
    {
      title: d.seoTitle || d.title,
      topic: d.excerpt || d.title,
      category,
      primaryKeyword,
      secondaryKeywords: queries.slice(1, 12).length ? queries.slice(1, 12) : (d.tags || []).slice(1),
      searchIntent: "informational",
      angle: `Rewrite of an existing page that Google already ranks around position ${c.position.toFixed(0)}. Fully satisfy every one of these real searches: ${queries.slice(0, 10).join("; ") || primaryKeyword}`,
    },
    research
  );
  plan.slug = c.slug;

  // 4. Write + edit + verify.
  const written = await generateArticle(plan, research, category, { minWords: 1200 });
  const edited = await editorialPass(written.contentHtml, plan, research);
  // If grading the live version fails, don't treat it as "scored 0".
  const current = await reviewArticle(d.content || "", plan).catch(() => null);
  const fact = await factCheck(edited.html, research);

  const better = current ? edited.review.score > current.score : true;
  const passes = edited.review.score >= QUALITY_GATE.publishAt && fact.confidence >= minFactCheckConfidence;
  if (!better || !passes) {
    await ref.update({ lastRefreshedAt: FieldValue.serverTimestamp() }); // respect cooldown either way
    await log(
      "warning",
      `Kept current /${c.slug}: new quality ${edited.review.score} vs current ${current?.score ?? "n/a"}, fact confidence ${fact.confidence}`,
      c.id
    );
    return "kept";
  }

  let html = ensureHeadingIds(edited.html);
  const toc = extractToc(html);
  const linkables = (await getLinkableArticles()).filter((a) => a.id !== c.id);
  const linked = await insertInternalLinks(html, linkables, { categoryId: d.categoryId, tags: plan.secondaryKeywords });
  html = injectAdPlaceholders(linked.html);
  const wordCount = countWords(edited.html);

  await ref.update({
    content: html,
    contentJson: {},
    excerpt: written.excerpt || d.excerpt,
    faqs: written.faqs.length ? written.faqs : d.faqs || [],
    toc,
    internalLinks: linked.links,
    wordCount,
    readingTime: Math.max(1, Math.ceil(wordCount / 250)),
    seoTitle: plan.seoTitle || d.seoTitle,
    seoDescription: plan.metaDescription || d.seoDescription,
    seoScore: computeSeoScore({
      html,
      seoTitle: plan.seoTitle,
      metaDescription: plan.metaDescription,
      primaryKeyword: plan.primaryKeyword,
      wordCount,
      faqCount: written.faqs.length,
      internalLinkCount: linked.links.length,
      hasImage: !!d.featuredImage,
    }),
    readabilityScore: computeReadabilityScore(html),
    updatedAt: FieldValue.serverTimestamp(),
    lastRefreshedAt: FieldValue.serverTimestamp(),
  });

  submitToIndexNow([canonicalFor(c.slug)]).catch(() => {});
  await log(
    "success",
    `Refreshed /${c.slug} (pos ${c.position.toFixed(1)}, ${c.impressions} impr): quality ${current?.score ?? "n/a"} → ${edited.review.score}, ${wordCount} words, targets "${primaryKeyword}"`,
    c.id
  );
  return "updated";
}

export async function runContentRefresh(limit: number = REFRESH.perRun): Promise<{
  candidates: number;
  updated: number;
  kept: number;
  failed: number;
}> {
  const settings = await getEngineSettings();
  if (!settings.autoPublishEnabled) {
    await log("warning", "Auto-publish disabled in settings; refresh skipped");
    return { candidates: 0, updated: 0, kept: 0, failed: 0 };
  }

  const candidates = await findCandidates(limit);
  if (!candidates.length) {
    await log("info", "No striking-distance pages to refresh right now");
    return { candidates: 0, updated: 0, kept: 0, failed: 0 };
  }

  let updated = 0;
  let kept = 0;
  let failed = 0;
  for (const c of candidates) {
    try {
      const r = await refreshOne(c, settings.minFactCheckConfidence);
      if (r === "updated") updated++;
      else kept++;
    } catch (err) {
      failed++;
      await log("error", `Refresh failed for /${c.slug}: ${String(err)}`, c.id);
    }
  }
  await log("success", `Refresh run: ${updated} updated, ${kept} kept, ${failed} failed`);
  return { candidates: candidates.length, updated, kept, failed };
}
