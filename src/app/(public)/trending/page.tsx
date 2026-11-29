import Link from "next/link";
import type { Metadata } from "next";
import { Sparkle, ArrowLeft } from "@phosphor-icons/react/dist/ssr";
import { AnimatedArticleGrid } from "@/components/shared/AnimatedGrid";
import { getArticleCards } from "@/lib/firebase/server-data";

// Previously a hardcoded 2025 demo list (fake view counts, 4 of 5 links 404'd)
// that never changed. Now real articles, refreshed hourly.
export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Trending Articles",
  description: "The most-read DeskNomads guides on AI tools, remote work and online income right now.",
  alternates: { canonical: "/trending" },
};

export default async function TrendingPage() {
  const cards = await getArticleCards({ trendingOnly: true, limit: 24 }).catch(() => []);
  const articles = cards.map((a) => ({
    id: a.id,
    title: a.title,
    slug: a.slug,
    excerpt: a.excerpt,
    featuredImage: a.featuredImage,
    readingTime: a.readingTime,
    views: a.views,
    publishedAt: a.publishedAt || a.createdAt,
  }));

  return (
    <div className="min-h-[calc(100vh-var(--dn-nav-height))] py-12 md:py-16">
      {/* Background subtle glow */}
      <div className="fixed inset-0 pointer-events-none" aria-hidden="true">
        <div
          className="absolute top-[10%] left-[20%] w-[500px] h-[500px] rounded-full opacity-[0.05]"
          style={{
            background: "radial-gradient(circle, rgba(59,130,246,0.3) 0%, transparent 70%)",
            filter: "blur(90px)",
          }}
        />
      </div>

      <div className="dn-container relative z-10">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs text-[var(--dn-text-muted)] hover:text-white transition-colors duration-300 mb-8"
        >
          <ArrowLeft size={14} />
          Back to Home
        </Link>

        <div className="max-w-3xl mb-12">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider text-[var(--dn-accent)] bg-[var(--dn-primary)]/10 border border-[var(--dn-primary)]/20 mb-4">
            <Sparkle size={12} weight="fill" />
            Most Popular
          </div>
          <h1 className="text-3xl md:text-4xl lg:text-5xl font-extrabold text-white tracking-tight leading-tight mb-4">
            Trending Articles
          </h1>
          <p className="text-base text-[var(--dn-text-secondary)] leading-relaxed">
            The most-read guides on DeskNomads right now.
          </p>
        </div>

        <AnimatedArticleGrid articles={articles} />
      </div>
    </div>
  );
}
