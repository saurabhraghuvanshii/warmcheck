import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Self-contained server for the Lambda Web Adapter (see template.yaml).
  output: "standalone",
  poweredByHeader: false,
  // Don't let `next dev` add upgrade nudges to AGENTS.md.
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // The secret links live in the URL, so never pass them on as a referrer.
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default nextConfig;
