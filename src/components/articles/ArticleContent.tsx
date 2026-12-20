import { stripAdPlaceholders } from "@/lib/ai/ads";

/** Article body HTML. Legacy AdSense placeholders are removed (ads come from the Adcash Autotag). */
export default function ArticleContent({ html }: { html: string }) {
  return (
    <div
      className="article-content"
      dangerouslySetInnerHTML={{ __html: stripAdPlaceholders(html) }}
    />
  );
}
