/**
 * Article Generation — produces an intent-sized (~900-3500 word), human-feeling,
 * structured HTML article from a content plan + research, with FAQs and an excerpt.
 */
import { chat, chatJSON } from "./openrouter";
import { MODELS } from "./config";
import type { ContentPlan, ResearchData, FAQ } from "@/types";

export interface GeneratedArticle {
  contentHtml: string;
  excerpt: string;
  faqs: FAQ[];
  wordCount: number;
}

/** Phrases that mark text as generic AI output. Shared with the editor. */
export const AI_TELL_PHRASES = [
  "in today's fast-paced", "in today's digital", "in the ever-evolving", "ever-changing landscape",
  "let's dive in", "dive into", "delve", "the realm of", "navigating the", "navigate the complexities",
  "unlock the power", "unlock the potential", "unleash", "game-changer", "game changer",
  "revolutionize", "seamlessly", "elevate your", "embark on", "a testament to", "tapestry",
  "it's important to note", "it is important to note", "in conclusion", "in summary",
  "whether you're a", "look no further", "harness the power", "supercharge", "cutting-edge",
];

const QUALITY_RULES = `QUALITY RULES (strict):
- Write like a practitioner who has actually used these tools and done this work, explaining it to a smart friend. Plain words, varied rhythm, opinions where you have grounds for them.
- ANSWER FIRST: the first 2-3 sentences must directly answer the search query (this is what Google shows in snippets and AI Overviews). No warm-up.
- Be specific: exact menu paths and button names, real plan names and prices, concrete limits, real example prompts/inputs/outputs. Specific beats comprehensive.
- Include the honest parts generic articles skip: limitations, who this is NOT for, common mistakes, what actually goes wrong (use the REAL USER EXPERIENCES from the research).
- Make decisions for the reader: say what you'd pick and why, and give a simple rule for choosing.
- Every paragraph must add new information. No restating, no summaries of what you just said.
- CRITICAL — do NOT fabricate. Never invent statistics, percentages, prices, dates, study results, quotes, testimonials, or personal anecdotes ("I tested…", "our team found…"). Only state a specific figure if it appears in the RESEARCH block, and link it to that source. If a figure isn't available, describe it qualitatively or omit it.
- LINKS: only link to URLs listed in the RESEARCH sources. Never invent or guess a URL.
- BANNED phrases (never use): ${AI_TELL_PHRASES.map((p) => `"${p}"`).join(", ")}.

SCANNABILITY RULES (readers skim):
- SHORT paragraphs: 1-3 sentences. Never more than 4.
- <strong>Bold</strong> the key takeaway in many paragraphs so a skimmer gets the point.
- Use <ul>/<ol> lists where items, steps or options are enumerated. Steps are always a numbered <ol>.
- For list items that define something, lead with a bolded term: <li><strong>Term:</strong> explanation</li>.
- Use a <blockquote> only for a genuinely important tip or warning (these render as callout boxes) — at most one per major section, 1-2 sentences.
- Use <table> for any comparison of tools, plans or options.
- Front-load value: the first sentence of each section delivers its main point.`;

function htmlInstructions(plan: ContentPlan, targetWords: number): string {
  const outline = plan.outline
    .map((s) => `${s.level === 2 ? "##" : "###"} ${s.heading}${s.points?.length ? ` — cover: ${s.points.join("; ")}` : ""}`)
    .join("\n");
  return `Output clean semantic HTML for the article BODY only (no <html>/<head>/<body>, no markdown fences).
Allowed tags: <h2 id="..."> <h3 id="..."> <p> <ul> <ol> <li> <strong> <em> <a href> <blockquote> <table> <thead> <tbody> <tr> <th> <td>.
- Do NOT include an <h1> (the title is rendered separately).
- Every <h2> and <h3> MUST have a unique, kebab-case id attribute.
- Open with 2-3 sentences that directly answer the query, then a <blockquote> with the 2-3 key takeaways ("Quick answer" / "Short version"), then get straight into the substance. No heading on the intro.
- Follow this outline (it was designed for this specific search intent — keep its shape):
${outline}
- Must also cover: ${(plan.mustCover || []).join("; ") || "(see outline)"}.
- What makes this article better than the current top results: ${plan.uniqueValue || plan.angle}. Deliver on it explicitly.
- End with a short, specific wrap-up section (a concrete next step or decision rule — not "Conclusion", not a recap). No "Related Resources" or further-reading section.
- Target about ${targetWords} words (±20%). Do not pad to reach length; if the topic is fully covered sooner, stop.`;
}

export async function generateArticle(
  plan: ContentPlan,
  research: ResearchData,
  category: string,
  options: { minWords?: number } = {}
): Promise<GeneratedArticle> {
  const targetWords = plan.targetWords || 1800;
  const minWords = Math.min(options.minWords ?? 1200, Math.round(targetWords * 0.8));
  const list = (items?: string[]) => (items?.length ? items.map((s) => `- ${s}`).join("\n") : "(none)");
  const researchBlock = research.sources.length
    ? `RESEARCH (cite with <a href> to these source URLs only):
Summary: ${research.summary}
Facts & figures:\n${list(research.statistics)}
Insights:\n${list(research.expertInsights)}
REAL USER EXPERIENCES (problems, gotchas, tips people report):\n${list(research.userExperiences)}
Sources:\n${research.sources.map((s, i) => `[${i + 1}] ${s.title} — ${s.url}`).join("\n")}`
    : "No external research available — rely on accurate, general domain expertise, avoid specific figures, and include no external links.";

  const system = `You are a senior writer for DeskNomads, a practical publication on AI tools, remote work and online income. You write in the ${category} category for readers who want to get something done. ${QUALITY_RULES}`;

  const user = `Write the full article.

SEO Title: ${plan.seoTitle}
Primary keyword: ${plan.primaryKeyword} (use naturally; do not keyword-stuff)
Secondary keywords: ${plan.secondaryKeywords.join(", ")}
Search intent: ${plan.searchIntent}
Reader's problem: ${plan.readerProblem || plan.searchIntent}
Angle: ${plan.angle}

${researchBlock}

${htmlInstructions(plan, targetWords)}`;

  const contentHtml = await chat(
    [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    { model: MODELS.text, temperature: 0.7, maxTokens: 16000 }
  );

  let cleanHtml = stripFences(contentHtml);
  let wordCount = countWords(cleanHtml);

  // Enforce the minimum length with a single expansion pass (deepen, don't pad).
  if (wordCount < minWords) {
    try {
      const expanded = await chat(
        [
          { role: "system", content: system },
          {
            role: "user",
            content: `The following article is ${wordCount} words; the topic needs about ${targetWords}. Deepen it to roughly ${targetWords} words by making existing sections more concrete (exact steps, real examples, honest limitations, troubleshooting, a comparison table if one is missing) and covering anything missing from: ${(plan.mustCover || []).join("; ") || "the outline"}. Do NOT repeat sentences, pad, or fabricate figures or URLs. Preserve all existing headings/ids. Return the COMPLETE article as HTML body only.\n\nRESEARCH:\n${researchBlock}\n\nCURRENT ARTICLE:\n${cleanHtml}`,
          },
        ],
        { model: MODELS.text, temperature: 0.7, maxTokens: 16000 }
      );
      const expandedClean = stripFences(expanded);
      const expandedCount = countWords(expandedClean);
      if (expandedCount > wordCount) {
        cleanHtml = expandedClean;
        wordCount = expandedCount;
      }
    } catch {
      // Keep the original draft if expansion fails.
    }
  }

  // Generate excerpt + FAQ answers in one structured call.
  const meta = await chatJSON<{ excerpt: string; faqs: FAQ[] }>([
    {
      role: "system",
      content: "You write concise SEO metadata and FAQ answers grounded in an article.",
    },
    {
      role: "user",
      content: `Based on this article, produce:
1. An excerpt: 1-2 sentences (<= 200 chars) that summarize the value.
2. Answers to these FAQ questions (2-4 sentences each). Answer directly in the first sentence, stay accurate to the article, and don't invent figures:
${(plan.faqTopics.length ? plan.faqTopics : ["What is this about?"]).map((q) => `- ${q}`).join("\n")}

Article (truncated):
${cleanHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 9000)}

Return ONLY JSON: {"excerpt":"...","faqs":[{"question":"...","answer":"..."}]}`,
    },
  ]);

  return {
    contentHtml: cleanHtml,
    excerpt: (meta.excerpt || "").slice(0, 240),
    faqs: (meta.faqs || []).filter((f) => f.question && f.answer),
    wordCount,
  };
}

function stripFences(html: string): string {
  return html
    .trim()
    .replace(/^```(?:html)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
}

export function countWords(html: string): number {
  const text = html.replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/g, " ");
  return text.split(/\s+/).filter(Boolean).length;
}
