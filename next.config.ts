import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  images: { formats: ["image/avif", "image/webp"] },
  // The location database is read from disk at runtime, so make sure standalone builds include it.
  outputFileTracingIncludes: {
    "/api/track": ["./node_modules/@ip-location-db/dbip-city-mmdb/*.mmdb"],
  },
};

export default nextConfig;
