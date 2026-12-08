import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Значок dev-режима по умолчанию слева внизу перекрывает низ сайдбара.
  devIndicators: { position: "bottom-right" },
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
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
