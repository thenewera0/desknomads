/**
 * Content Planner — produces the editorial plan (SEO title, slug, keywords,
 * intent, angle, meta description, FAQ topics, outline) before generation.
 *
 * The plan is driven by what the searcher needs, not a fixed template: every
 * article used to get the same skeleton (TL;DR → case study → pros/cons →
 * expert insights → conclusion → resources) and the same 2,500+ words, which
 * forces padding and leaves an obvious mass-production footprint.
 */
import slugify from "slugify";
import { chatJSON } from "./openrouter";
import type { ContentPlan, ResearchData } from "@/types";
import type { ScoredOpportunity } from "./scoring";

export function toSlug(text: string): string {
  return slugify(text, { lower: true, strict: true, trim: true }).slice(0, 80);
}

const clampWords = (n: unknown) => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(900, Math.min(3500, Math.round(v))) : 1800;
};

export async function createContentPlan(
  opp: Pick<
    ScoredOpportunity,
    "title" | "topic" | "category" | "primaryKeyword" | "secondaryKeywords" | "searchIntent" | "angle"
  >,
  research: ResearchData | string
): Promise<ContentPlan> {
  const r = typeof research === "string" ? null : research;
  const summary = typeof research === "string" ? research : research.summary;
  const list = (items?: string[]) => (items?.length ? items.map((x) => `- ${x}`).join("\n") : "(none)");

  const system = `You are DeskNomads' head of SEO content strategy. You design article blueprints that fully satisfy the searcher faster and better than the pages currently ranking. You plan for usefulness first: the structure and length follow the search intent, never a template.`;

  const user = `Create the editorial plan for this article.

Working title: ${opp.title}
Topic: ${opp.topic}
Category: ${opp.category}
Primary keyword (the real search query): ${opp.primaryKeyword}
Secondary keywords: ${opp.secondaryKeywords.join(", ")}
Search intent: ${opp.searchIntent}
Angle: ${opp.angle}

Research summary: ${summary || "(use general expertise)"}

What the current top-ranking pages cover:
${list(r?.serpCoverage)}

Real user experiences / pain points (forums):
${list(r?.userExperiences)}

Return ONLY JSON:
{
  "seoTitle": "<= 60 chars, contains the primary keyword, specific promise, no clickbait, no ALL CAPS",
  "slug": "short-kebab-case-slug (3-6 words, no year unless the topic is year-specific)",
  "primaryKeyword": "...",
  "secondaryKeywords": ["6-10 semantic keywords"],
  "searchIntent": "...",
  "readerProblem": "the concrete problem the searcher has, in their own words",
  "uniqueValue": "what this article will give that the top results above do NOT (a missing step, an honest limitation, a better comparison, a worked example, a decision rule…)",
  "angle": "the differentiated angle",
  "metaDescription": "140-158 chars, states the answer/benefit, includes keyword",
  "targetWords": 900-3500,
  "mustCover": ["subtopics from the top-ranking pages a complete answer needs"],
  "faqTopics": ["4-6 real follow-up questions NOT already answered by a section"],
  "outline": [
    {"heading":"H2 section title","level":2,"points":["key point","key point"]},
    {"heading":"H3 subsection","level":3,"points":["..."]}
  ]
}

Rules for the outline:
- Shape it to the intent. A "how to" query → prerequisites, numbered steps, troubleshooting. A "best X" query → quick picks, comparison table, per-option verdicts, how to choose. A "what is / can I" query → direct answer, how it works, limits, alternatives. Do NOT add case studies, statistics, "expert insights" or pros/cons sections unless they genuinely serve this query.
- Headings must be specific and descriptive (not "Introduction", "Conclusion", "Expert Insights", "Final Thoughts"). Question-style H2s are good where they match real searches.
- Cover everything in mustCover, plus the uniqueValue.
- targetWords: quick how-to/definition 900-1400; standard guide 1400-2200; comparisons/"best of" 2000-3000. Never pick a length the topic can't fill without padding.`;

  // Models occasionally return a partial plan (or wrap it in {"plan": …}) when
  // a provider is degraded; a plan with no outline produces a template-less
  // ramble, so retry once before falling back.
  let plan = {} as ContentPlan;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await chatJSON<ContentPlan & { plan?: ContentPlan }>([
      { role: "system", content: system },
      { role: "user", content: user },
    ]);
    plan = raw.plan && typeof raw.plan === "object" ? raw.plan : raw;
    if (Array.isArray(plan.outline) && plan.outline.length >= 3) break;
  }

  // Normalize / guard fields
  plan.slug = toSlug(plan.slug || plan.seoTitle || opp.title);
  plan.primaryKeyword = plan.primaryKeyword || opp.primaryKeyword;
  plan.secondaryKeywords = plan.secondaryKeywords?.length
    ? plan.secondaryKeywords
    : opp.secondaryKeywords;
  plan.searchIntent = plan.searchIntent || opp.searchIntent;
  plan.angle = plan.angle || opp.angle;
  plan.faqTopics = plan.faqTopics || [];
  plan.outline = plan.outline || [];
  plan.mustCover = plan.mustCover || [];
  plan.targetWords = clampWords(plan.targetWords);
  plan.seoTitle = (plan.seoTitle || opp.title).slice(0, 70);
  plan.metaDescription = (plan.metaDescription || opp.topic).slice(0, 160);
  return plan;
}
