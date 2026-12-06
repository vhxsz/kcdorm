import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Vercel restores .next/cache between builds, and a warm Turbopack cache
    // shipped stale CSS (new markup, old stylesheet). Build from scratch.
    turbopackFileSystemCacheForBuild: false,
  },
};

export default nextConfig;
