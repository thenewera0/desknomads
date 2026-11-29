/**
 * Research Layer — gathers sources before writing, via Tavily.
 *
 * Three angles, each feeding a different part of article quality:
 *   1. The exact search query  → what the current top results cover (SERP
 *      proxy), so the plan covers everything a ranking page must, then more.
 *   2. Forum/Reddit experiences → real user problems, gotchas and tips: the
 *      first-hand texture generic AI articles lack.
 *   3. Recent developments      → fresh, citable facts (prices, releases, limits).
 */
import { chatJSON } from "./openrouter";
import { tavilySearch } from "./tavily";
import type { ResearchData } from "@/types";

type Source = ResearchData["sources"][number];

export async function gatherResearch(
  topic: string,
  primaryKeyword: string
): Promise<ResearchData> {
  const year = new Date().getUTCFullYear();
  const [serp, forums, fresh] = await Promise.allSettled([
    tavilySearch(primaryKeyword, { searchDepth: "advanced", maxResults: 8 }),
    tavilySearch(`${primaryKeyword} reddit experience tips problems`, { searchDepth: "basic", maxResults: 6 }),
    tavilySearch(`${topic} ${year} latest pricing features changes`, { searchDepth: "advanced", maxResults: 6, days: 180 }),
  ]);

  const sources: Source[] = [];
  const seen = new Set<string>();
  const answers: string[] = [];
  const bucket = (r: typeof serp): Source[] => {
    if (r.status !== "fulfilled") return [];
    if (r.value.answer) answers.push(r.value.answer);
    const out: Source[] = [];
    for (const item of r.value.results) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      const s = {
        title: item.title,
        url: item.url,
        snippet: (item.content || "").slice(0, 700),
        published: item.published_date,
      };
      sources.push(s);
      out.push(s);
    }
    return out;
  };
  const serpSources = bucket(serp);
  const forumSources = bucket(forums);
  const freshSources = bucket(fresh);

  // If research returned nothing (e.g. API hiccup), degrade gracefully.
  if (sources.length === 0) {
    return { summary: "", sources: [], statistics: [], expertInsights: [], serpCoverage: [], userExperiences: [] };
  }

  const fmt = (list: Source[]) =>
    list.map((s) => `[${sources.indexOf(s) + 1}] ${s.title} (${s.url})\n${s.snippet}`).join("\n\n");

  const digest = `## TOP-RANKING PAGES for "${primaryKeyword}"
${fmt(serpSources) || "(none)"}

## FORUM / REDDIT DISCUSSIONS
${fmt(forumSources) || "(none)"}

## RECENT DEVELOPMENTS
${fmt(freshSources) || "(none)"}`.slice(0, 16000);

  let parsed: {
    summary?: string;
    statistics?: string[];
    expertInsights?: string[];
    serpCoverage?: string[];
    userExperiences?: string[];
  } = {};
  try {
    parsed = await chatJSON<typeof parsed>([
      {
        role: "system",
        content:
          "You are a research analyst. Extract only concrete, verifiable facts from the provided sources. Never invent numbers, prices or quotes. Every item must cite its source number like [3].",
      },
      {
        role: "user",
        content: `Topic: ${topic}\nSearch query: ${primaryKeyword}\n\n${digest}

Return ONLY JSON:
{
  "summary": "2-3 sentence synthesis of what a searcher needs to know",
  "statistics": ["concrete figure/price/limit/date + [n]", "..."],
  "expertInsights": ["specific, non-obvious insight + [n]", "..."],
  "serpCoverage": ["each subtopic, question or section the TOP-RANKING PAGES cover", "..."],
  "userExperiences": ["a real problem, gotcha, workaround or tip people report in the FORUM sources + [n]", "..."]
}
Up to 10 statistics, 6 insights, 12 serpCoverage items, 8 userExperiences. Empty arrays are fine when the sources don't support an item.`,
      },
    ]);
  } catch {
    // Fall through with whatever the search APIs answered.
  }

  return {
    summary: parsed.summary || answers.join(" ").slice(0, 600),
    sources,
    statistics: parsed.statistics || [],
    expertInsights: parsed.expertInsights || [],
    serpCoverage: parsed.serpCoverage || [],
    userExperiences: parsed.userExperiences || [],
  };
}
