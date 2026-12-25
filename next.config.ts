import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["unpdf", "pdf-lib", "stripe"],
  async redirects() {
    return [
      {
        source: "/",
        has: [{ type: "host", value: "www.bidcheck.au" }],
        destination: "https://bidcheck.au/",
        statusCode: 301,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.bidcheck.au" }],
        destination: "https://bidcheck.au/:path*",
        statusCode: 301,
      },
    ];
  },
};

export default nextConfig;
