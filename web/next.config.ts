import type { NextConfig } from "next";

// The browser calls /api/... on this app's own address and Next forwards it to the Edgeline API.
// Same origin, so no CORS setup is needed, and Vercel preview deployments work too.
// API_URL is read at build time: set it in Vercel to the deployed API (e.g. https://edgeline-api.vercel.app).
const apiUrl = (process.env.API_URL || "http://localhost:4000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${apiUrl}/:path*` }];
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
