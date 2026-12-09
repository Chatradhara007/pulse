import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The website lives in web/ inside the pulse repo; pin the root so Turbopack
  // doesn't pick up unrelated lockfiles higher up the disk.
  turbopack: { root: __dirname },
  poweredByHeader: false,
  experimental: {
    // Pages you've just opened (or that were preloaded) are reused for a short while, so going
    // back and forth between them is instant instead of asking the server again each time.
    staleTimes: { dynamic: 20, static: 60 },
    // Hovering a link loads the whole page ahead of the click, not just its loading skeleton.
    dynamicOnHover: true,
  },
  async headers() {
    return [{
      source: "/(.*)",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Content-Security-Policy", value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
};

export default nextConfig;
