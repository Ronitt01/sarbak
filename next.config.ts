import type { NextConfig } from "next";

// Cache Components is off on purpose: every page reads SQLite and env at request time.
const nextConfig: NextConfig = {
  devIndicators: false, // keeps the dev badge off the chat bar in demo recordings
  serverExternalPackages: ["pdfkit"],
  turbopack: {
    root: __dirname, // a lockfile in a parent folder otherwise confuses root detection
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
