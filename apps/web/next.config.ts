import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Don't advertise the framework in every response.
  poweredByHeader: false,
  // No floating dev badge over the bottom bar (and out of screenshots).
  devIndicators: false,
};

export default nextConfig;
