import type { NextConfig } from "next";

const config: NextConfig = {
  // @obol/core ships TypeScript source; Next compiles it with the app.
  transpilePackages: ["@obol/core"],
};

export default config;
