/**
 * Editorial Quality Gate — the "editor" pass between writing and publishing.
 *
 *   1. Strip hallucinated external links (only research-source URLs survive).
 *   2. Detect generic AI phrasing.
 *   3. Grade the draft against a reader-first rubric (0-100).
 *   4. If it falls short, revise once with the editor's concrete fixes,
 *      re-grade, and keep whichever version scored higher.
 *
 * The pipeline publishes only drafts that clear QUALITY_GATE.publishAt; the rest
 * go to the review queue. Fact-checking stays a separate, independent gate.
 */
import { chat, chatJSON } from "./openrouter";
import { MODELS, QUALITY_GATE, getSiteHost } from "./config";
import { AI_TELL_PHRASES, countWords } from "./writer";
import type { ContentPlan, ResearchData } from "@/types";

export interface QualityReview {
  score: number; // 0-100
  breakdown: Record<string, number>;
  fixes: string[];
  aiTells: string[];
}

export interface EditorialResult {
  html: string;
  review: QualityReview;
  revised: boolean;
  removedLinks: number;
}

const normUrl = (u: string) => u.replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();

/** Unwrap external links that don't point at a research source (keeps the text). */
export function sanitizeExternalLinks(html: string, research: ResearchData): { html: string; removed: number } {
  const allowed = new Set(research.sources.map((s) => normUrl(s.url)));
  const siteHost = getSiteHost();
  let removed = 0;
  const out = html.replace(/<a\s+[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (full, url: string, text: string) => {
    let host = "";
    try {
      host = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      removed++;
      return text;
    }
    if (host === siteHost || allowed.has(normUrl(url))) return full;
    removed++;
    return text;
  });
  return { html: out, removed };
}

export function findAiTells(html: string): string[] {
  const text = html
    .replace(/<[^>]+>/g, " ")
    .toLowerCase()
    .replace(/[’]/g, "'")
    // Quoted mentions ("avoid words like "delve"") are examples, not usage.
    .replace(/["“”][^"“”]{0,80}["“”]/g, " ");
  return AI_TELL_PHRASES.filter((p) => text.includes(p));
}

const RUBRIC = {
  answersQuery: "The first 2-3 sentences directly answer the search query; the article fully satisfies the intent.",
  specificity: "Concrete steps, names, settings, examples, prices/limits (from sources). Low = vague generalities.",
  originality: "Adds something the typical top results lack: honest limitations, a decision rule, a worked example, troubleshooting. Low = generic rehash.",
  trust: "No fabricated-looking figures, fake anecdotes or overclaims; balanced, with caveats where due.",
  readability: "Short paragraphs, lists/tables where useful, no padding or repetition, natural human voice.",
} as const;

export async function reviewArticle(html: string, plan: ContentPlan): Promise<QualityReview> {
  const aiTells = findAiTells(html);
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 14000);

  const ask = () => chatJSON<{ weaknesses?: string[]; scores: Record<string, number>; fixes: string[] }>(
    [
      {
        role: "system",
        content:
          "You are a demanding senior editor at a respected how-to publication. You first list the draft's real weaknesses, then grade it against a rubric. Calibration: a typical AI-written draft is generic and scores 5-6; 7 = solid; 8 = better than most pages ranking on Google for this query; 9-10 = exceptional, rare. Generic filler, vague advice or unsupported figures cap the relevant criterion at 6. Your fixes are concrete edit instructions, not praise."
      },
      {
        role: "user",
        content: `Search query: ${plan.primaryKeyword}
Intent: ${plan.searchIntent}
Reader's problem: ${plan.readerProblem || "(not given)"}

Grade the draft 0-10 on each criterion:
${Object.entries(RUBRIC)
  .map(([k, v]) => `- ${k}: ${v}`)
  .join("\n")}

Then list up to 8 specific fixes that would most improve it (e.g. "Section 'X' is vague: add the exact steps to …", "Intro doesn't answer the query: state …", "Remove the repeated point about …").

DRAFT:
${text}

Return ONLY JSON (weaknesses first): {"weaknesses":["..."],"scores":{"answersQuery":0,"specificity":0,"originality":0,"trust":0,"readability":0},"fixes":["..."]}`,
      },
    ],
    { model: MODELS.text, temperature: 0.2 }
  );

  // A malformed verdict must never be read as "scored 0" — retry, then fail loudly.
  const valid = (v: { scores?: Record<string, number> }) =>
    !!v?.scores && Object.keys(RUBRIC).every((k) => Number.isFinite(Number(v.scores![k])));
  let verdict = await ask();
  if (!valid(verdict)) verdict = await ask();
  if (!valid(verdict)) throw new Error("Editorial review returned no usable scores");

  const breakdown: Record<string, number> = {};
  let sum = 0;
  for (const k of Object.keys(RUBRIC)) {
    const v = Math.max(0, Math.min(10, Number(verdict.scores?.[k]) || 0));
    breakdown[k] = v;
    sum += v;
  }
  // 5 criteria × 10 = 50 → scale to 100, then penalize AI-tell phrasing.
  const score = Math.max(0, Math.round(sum * 2) - Math.min(15, aiTells.length * 3));
  const fixes = (verdict.fixes || []).filter(Boolean).slice(0, 8);
  if (aiTells.length) fixes.push(`Rewrite sentences using these generic phrases: ${aiTells.join(", ")}`);
  return { score, breakdown, fixes, aiTells };
}

async function reviseArticle(html: string, review: QualityReview, plan: ContentPlan, research: ResearchData): Promise<string> {
  const sources = research.sources.map((s, i) => `[${i + 1}] ${s.title} — ${s.url}`).join("\n");
  const revised = await chat(
    [
      {
        role: "system",
        content:
          "You are a senior editor revising a draft for a practical how-to publication. Apply the requested fixes precisely. Keep everything that already works. Never fabricate figures, quotes, anecdotes or URLs; only link to the listed sources. Output the complete revised article as HTML body only (no markdown fences), preserving every heading's id attribute.",
      },
      {
        role: "user",
        content: `Search query: ${plan.primaryKeyword}
Reader's problem: ${plan.readerProblem || plan.searchIntent}

FIXES TO APPLY:
${review.fixes.map((f, i) => `${i + 1}. ${f}`).join("\n")}

Research facts you may use:
${[...research.statistics, ...(research.userExperiences || []), ...research.expertInsights].map((s) => `- ${s}`).join("\n") || "(none)"}
Allowed link sources:
${sources || "(none — no external links)"}

DRAFT:
${html}`,
      },
    ],
    { model: MODELS.text, temperature: 0.5, maxTokens: 16000 }
  );
  return revised.trim().replace(/^```(?:html)?\s*/i, "").replace(/\s*```$/i, "").trim();
}

/** Full editorial pass: sanitize → grade → (revise → re-grade) → best version. */
export async function editorialPass(html: string, plan: ContentPlan, research: ResearchData): Promise<EditorialResult> {
  const first = sanitizeExternalLinks(html, research);
  let best = first.html;
  let removedLinks = first.removed;
  let review = await reviewArticle(best, plan);
  let revised = false;

  if ((review.score < QUALITY_GATE.reviseBelow || review.aiTells.length > 0) && review.fixes.length) {
    try {
      const candidateRaw = await reviseArticle(best, review, plan, research);
      // Guard against truncated rewrites from the model.
      if (countWords(candidateRaw) >= countWords(best) * 0.75) {
        const candidate = sanitizeExternalLinks(candidateRaw, research);
        const candidateReview = await reviewArticle(candidate.html, plan);
        // Accept on a higher score, or an equal score with fewer AI tells.
        if (
          candidateReview.score > review.score ||
          (candidateReview.score === review.score && candidateReview.aiTells.length < review.aiTells.length)
        ) {
          best = candidate.html;
          removedLinks += candidate.removed;
          review = candidateReview;
          revised = true;
        }
      }
    } catch {
      // Keep the original draft if the revision call fails.
    }
  }

  return { html: best, review, revised, removedLinks };
}
