import type { NextConfig } from "next";

// Grafana runs in Docker (see monitoring/). The app proxies it at /grafana so embedded
// panels share the app's origin and can be styled to match it.
const grafana = process.env.GRAFANA_INTERNAL_URL ?? "http://localhost:3001";

const nextConfig: NextConfig = {
  // Grafana expects /grafana/ with a trailing slash; Next would otherwise redirect it away.
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      { source: "/grafana", destination: `${grafana}/grafana/` },
      { source: "/grafana/:path*", destination: `${grafana}/grafana/:path*` },
    ];
  },
};

export default nextConfig;
