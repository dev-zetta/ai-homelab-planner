import type { NextConfig } from "next";

const isDesktopStaticBuild = process.env.AI_HOMELAB_DESKTOP === "1";

const nextConfig: NextConfig = isDesktopStaticBuild
  ? {
      output: "export",
      images: { unoptimized: true },
      trailingSlash: true,
    }
  : {};

export default nextConfig;
