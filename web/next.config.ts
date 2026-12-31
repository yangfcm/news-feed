import type { NextConfig } from "next";

// A static export: `next build` writes plain HTML, CSS and JS to out/, which Cloudflare serves
// as files. There is no Next.js server; the API is the Worker in ../worker.
const nextConfig: NextConfig = {
  output: "export",
  // Write out/login/index.html rather than out/login.html.
  trailingSlash: true,
  // Static export has no image optimisation server.
  images: { unoptimized: true },
  // cacheComponents and partialPrefetching, which create-next-app turns on, are not supported
  // with output: "export", so they are left out.
  turbopack: {
    // The repository root has a lockfile too, which Next.js would otherwise take for the root.
    root: import.meta.dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
