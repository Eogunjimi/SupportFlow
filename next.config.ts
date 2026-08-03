import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep these packages external to the server bundle (native/CJS deps).
  serverExternalPackages: ["pdf-parse", "bcryptjs"],
};

export default nextConfig;
