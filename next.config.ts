import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // In development, Next.js prints every Server Action call with its inputs in the terminal, and
  // those include passwords. Turn that off, so a password never shows on screen or in a pasted log.
  logging: { serverFunctions: false },
  experimental: {
    // A Server Action accepts at most 1 MB by default. Announcement PDFs may be 4 MB (a whole post
    // too), plus a few KB of form around them. Vercel accepts at most 4.5 MB in one request, so we
    // use the same limit here: what works on a laptop also works once the app is on Vercel.
    serverActions: { bodySizeLimit: "4.5mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
