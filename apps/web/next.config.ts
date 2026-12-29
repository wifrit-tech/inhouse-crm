import type { NextConfig } from "next";

const apiOrigin = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@crm/shared"],
  images: { unoptimized: true },
  async redirects() {
    // Emailed links carry a token. The API moves it into a cookie and comes back to the same page without it.
    return ["accept-invite", "reset-password"].map((page) => ({
      source: `/${page}`,
      has: [{ type: "query" as const, key: "token" }],
      destination: `/api/auth/${page}/open`,
      permanent: false,
    }));
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiOrigin}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
