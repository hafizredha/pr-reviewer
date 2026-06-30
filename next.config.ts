import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@google/generative-ai"],
  // Pin the workspace root so the local-agent lockfile doesn't confuse inference.
  turbopack: {
    root: path.join(__dirname),
  },
};

export default nextConfig;
