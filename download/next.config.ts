import type { NextConfig } from "next";

const isElectron = process.env.ELECTRON === "true";

const nextConfig: NextConfig = {
  // output: "export",
  images: { unoptimized: true },
  assetPrefix: isElectron ? '.' : undefined,
  basePath: isElectron ? '' : undefined,
  webpack: (config, { webpack }) => {
    config.plugins.push(
      new webpack.DefinePlugin({
        packageName: JSON.stringify("watchtower"),
      })
    );
    return config;
  },
};
module.exports = nextConfig;