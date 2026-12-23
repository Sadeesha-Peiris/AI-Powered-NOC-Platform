import type { NextConfig } from "next";

const grafana =
  process.env.GRAFANA_INTERNAL_URL ??
  "http://localhost:3001";

const monitoring =
  process.env.MONITORING_INTERNAL_URL ??
  "http://127.0.0.1:3003";

const localMonitoring =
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
          source: "/portal-api/api/auth/:path*",
          destination: `${monitoring}/api/auth/:path*`
        },
        {
          source: "/portal-api/api/devices/:id/performance",
          destination: `${monitoring}/api/devices/:id/performance`
        },
        {
          source: "/portal-api/api/collectors/manage/:path*",
          destination: `${monitoring}/api/collectors/manage/:path*`
        },
        {
          source: "/monitoring-api/devices/:path*",
          destination: `${monitoring}/api/devices/:path*`
        },
        {
          source: "/monitoring-api/live/:path*",
          destination: `${monitoring}/api/live/:path*`
        },
        {
          source: "/monitoring-api/collectors",
          destination: `${monitoring}/api/collectors`
        }
      ] : [])
    ];
  },
};

export default nextConfig;