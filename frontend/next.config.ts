import type { NextConfig } from "next";

const grafana =
  process.env.GRAFANA_INTERNAL_URL ??
  "http://localhost:3001";

const localMonitoring =
  process.env.NODE_ENV === "development" &&
  process.env.LOCAL_MONITORING_ENABLED === "true";

const nextConfig: NextConfig = {
  skipTrailingSlashRedirect: true,

  async rewrites() {
    return [
      {
        source: "/grafana",
        destination: `${grafana}/grafana/`
      },
      {
        source: "/grafana/:path*",
        destination: `${grafana}/grafana/:path*`
      },
      ...(localMonitoring ? [
        {
          source: "/monitoring-api/devices/:path*",
          destination: "http://127.0.0.1:3003/api/devices/:path*"
        },
        {
          source: "/monitoring-api/live/:path*",
          destination: "http://127.0.0.1:3003/api/live/:path*"
        },
        {
          source: "/monitoring-api/collectors",
          destination: "http://127.0.0.1:3003/api/collectors"
        }
      ] : [])
    ];
  },
};

export default nextConfig;
