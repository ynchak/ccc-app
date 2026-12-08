import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Значок dev-режима в любом углу перекрывает элементы интерфейса (низ
  // сайдбара, пагинацию, экспорт). Ошибки Next показывает и без него.
  devIndicators: false,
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
