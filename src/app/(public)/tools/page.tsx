import { Metadata } from "next";
import ToolsClient from "./ToolsClient";
import { getApprovedTools } from "@/lib/firebase/server-data";

// Cached on the CDN; the tool list is read on the server at most once an hour
// (previously every visitor's browser called /api/tools → a function per visit).
export const revalidate = 3600;

export const metadata: Metadata = {
  title: "AI Tools Directory | DeskNomads",
  description: "Browse the best curated AI tools, software, and platforms to automate your workflow and scale your productivity.",
  alternates: {
    canonical: "/tools",
  },
};

export default async function ToolsPage() {
  let tools: Awaited<ReturnType<typeof getApprovedTools>> = [];
  try {
    tools = (await getApprovedTools(100)).map((t) => ({ ...t, longDescription: "", screenshotUrl: "" }));
  } catch (err) {
    console.error("Tools directory fetch failed:", err);
  }
  return <ToolsClient initialTools={tools} />;
}
