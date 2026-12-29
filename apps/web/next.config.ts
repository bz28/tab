import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Don't advertise the framework in every response.
  poweredByHeader: false,
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@tab/db"],
};

export default nextConfig;
