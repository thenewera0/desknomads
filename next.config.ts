import type { NextConfig } from "next";
import path from "path";
import { mergeRedirects } from "./src/lib/merge-redirects";
import { bloggerRedirects } from "./src/lib/blogger-redirects";
import { BLOCKED_UA_PATTERN } from "./src/lib/blocked-bots";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.join(__dirname, "."),
  },
  // Keep server-only Node packages out of the bundle so they load correctly
  // in Vercel serverless functions (fixes "Failed to load external module").
  serverExternalPackages: ["firebase-admin", "google-auth-library"],
  images: {
    minimumCacheTTL: 2678400, // Cache optimized images at edge for 31 days to avoid repeat CPU transformations
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "picsum.photos",
      },
      {
        protocol: "https",
        hostname: "firebasestorage.googleapis.com",
      },
      {
        protocol: "https",
        hostname: "desknomads.firebasestorage.app",
      },
      {
        protocol: "https",
        hostname: "storage.googleapis.com",
      },
      {
        protocol: "https",
        hostname: "desknomads.store",
      },
      {
        protocol: "https",
        hostname: "www.desknomads.store",
      },
      {
        protocol: "https",
        hostname: "desknomads.shop",
      },
      {
        protocol: "https",
        hostname: "www.desknomads.shop",
      },
      {
        protocol: "https",
        hostname: "logo.clearbit.com",
      },
      {
        protocol: "https",
        hostname: "www.google.com",
      },
      {
        protocol: "https",
        hostname: "*.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "*.bp.blogspot.com",
      },
      {
        protocol: "https",
        hostname: "*.blogspot.com",
      },
    ],
  },
  // All redirects live here, NOT in proxy.ts: Next 16's proxy runs as a Node.js
  // function on every matched request (before the CDN cache), which made every
  // page view a billed Vercel Function call. Config redirects are evaluated by
  // Vercel's router for free. proxy.ts now only handles rare /search/label/* URLs.
  async redirects() {
    const moved = (source: string, destination: string) => ({ source, destination, statusCode: 301 as const });
    return [
      // Scrapers that cost CPU but send no visitors (see blocked-bots.ts) → robots.txt.
      {
        source: "/:path((?!robots\\.txt$).*)",
        has: [{ type: "header" as const, key: "user-agent", value: BLOCKED_UA_PATTERN }],
        destination: "/robots.txt",
        permanent: false,
      },
      // Legacy domain → canonical host.
      {
        source: "/:path*",
        has: [{ type: "host" as const, value: "(?:www\\.)?desknomads\\.shop" }],
        destination: "https://www.desknomads.store/:path*",
        statusCode: 301 as const,
      },
      // Bare apex → www for pages; .txt/.xml (ads.txt, robots, sitemaps) stay
      // servable on the apex so AdSense can fetch desknomads.store/ads.txt.
      {
        source: "/:path((?!.*\\.(?:txt|xml)$).*)",
        has: [{ type: "host" as const, value: "desknomads\\.store" }],
        destination: "https://www.desknomads.store/:path",
        statusCode: 301 as const,
      },
      // Merged duplicate articles → canonical article.
      ...Object.entries(mergeRedirects).map(([from, to]) => moved(from, to)),
      // Exact Blogger post map, then generic Blogger URL shapes.
      ...Object.entries(bloggerRedirects).map(([from, to]) => moved(from, to)),
      moved("/:y(\\d{4})/:m(\\d{2})/:slug([^/]+)\\.html", "/:slug"),
      moved("/p/about.html", "/about"),
      moved("/p/contact.html", "/contact"),
      moved("/p/privacy.html", "/privacy"),
      moved("/p/privacy-policy.html", "/privacy"),
      moved("/p/terms.html", "/terms"),
      moved("/p/terms-and-conditions.html", "/terms"),
      moved("/p/disclaimer.html", "/disclaimer"),
      moved("/p/:name([^/]+)\\.html", "/:name"),
      moved("/p/:name", "/:name"),
      moved("/:y(\\d{4})", "/"),
      moved("/:y(\\d{4})/:m(\\d{2})", "/"),
      moved("/feeds/:path*", "/feed.xml"),
      moved("/:path(.+)\\.html", "/:path"),
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-DNS-Prefetch-Control",
            value: "on",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
