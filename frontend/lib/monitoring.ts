// Grafana dashboards embedded in the portal. Panel ids and uids must match
// monitoring/grafana/build_dashboard.py and build_netdata_dashboard.py.

export const grafanaPath = "/grafana";

export const timeRanges = {
  "Last 15 minutes": "15m",
  "Last hour": "1h",
  "Last 6 hours": "6h",
  "Last 24 hours": "24h",
  "Last 7 days": "7d",
} as const;

export type TimeRange = keyof typeof timeRanges;

export const allDevices = "All devices";

export type MonitoringPanel = {
  id: number;
  title: string;
  description?: string;
  height: number;
  span: "tile" | "half" | "full";
};

export type GrafanaDashboard = {
  key: "network" | "device" | "system" | "netdata" | "trends";
  label: string;
  uid: string;
  slug: string;
  description: string;
  deviceMode: "all" | "single";
  deviceSource: string;
  defaultDevice?: string;
  defaultRange: TimeRange;
  panels: MonitoringPanel[];
};

const ping = 'probe_success{job="ping"}';

export const dashboards: GrafanaDashboard[] = [
  {
    key: "network",
    label: "Overview",
    uid: "innovera-network",
    slug: "network-overview",
    deviceMode: "all",
    deviceSource: ping,
    defaultRange: "Last hour",
    description: "Reachability, traffic, and interface health of every device",
    panels: [
      { id: 1, title: "Devices online", height: 96, span: "tile" },
      { id: 2, title: "Devices offline", height: 96, span: "tile" },
      { id: 3, title: "Average latency", height: 96, span: "tile" },
      { id: 4, title: "Total throughput", height: 96, span: "tile" },
      { id: 5, title: "Device status", description: "Ping reachability over time", height: 240, span: "full" },
      { id: 6, title: "Traffic per device", description: "Inbound above the axis, outbound below", height: 300, span: "half" },
      { id: 7, title: "Ping latency", description: "Round-trip time per device", height: 300, span: "half" },
      { id: 8, title: "Interface errors and discards", description: "Packets per second", height: 300, span: "half" },
      { id: 9, title: "Active alerts", description: "Firing and pending alert rules", height: 300, span: "half" },
      { id: 10, title: "Interfaces", description: "Current state of every polled interface", height: 420, span: "full" },
    ],
  },
  {
    key: "device",
    label: "Network Devices",
    uid: "innovera-device",
    slug: "device-overview",
    deviceMode: "single",
    deviceSource: ping,
    defaultDevice: "CORE-ROUTER-01",
    defaultRange: "Last 6 hours",
    description: "Status, traffic, and interfaces of one device",
    panels: [
      { id: 1, title: "Status", height: 96, span: "tile" },
      { id: 2, title: "Uptime", height: 96, span: "tile" },
      { id: 3, title: "Availability", height: 96, span: "tile" },
      { id: 4, title: "Latency", height: 96, span: "tile" },
      { id: 5, title: "Traffic per interface", description: "Inbound above the axis, outbound below", height: 300, span: "half" },
      { id: 6, title: "Ping latency", description: "Round-trip time", height: 300, span: "half" },
      { id: 7, title: "Interface errors and discards", description: "Packets per second", height: 280, span: "half" },
      { id: 8, title: "Reachability", description: "Ping, SNMP and exporter availability over time", height: 280, span: "half" },
      { id: 9, title: "Interfaces", description: "Current state of each interface on this device", height: 320, span: "full" },
    ],
  },
  {
    key: "system",
    label: "Servers",
    uid: "innovera-system",
    slug: "system-overview",
    deviceMode: "single",
    deviceSource: 'up{job="node"}',
    defaultDevice: "NOC-SERVER-01",
    defaultRange: "Last hour",
    description: "Performance and resource utilization of monitored servers",
    panels: [
      { id: 1, title: "CPU usage", height: 96, span: "tile" },
      { id: 2, title: "Memory usage", height: 96, span: "tile" },
      { id: 3, title: "Root disk usage", height: 96, span: "tile" },
      { id: 4, title: "Load (1 min)", height: 96, span: "tile" },
      { id: 5, title: "CPU usage by type", description: "Percent of total CPU", height: 300, span: "half" },
      { id: 6, title: "Memory", description: "Used, cache and buffers, total", height: 300, span: "half" },
      { id: 7, title: "Network traffic", description: "Received above the axis, sent below", height: 280, span: "half" },
      { id: 8, title: "Disk throughput", description: "Read above the axis, write below", height: 280, span: "half" },
      { id: 9, title: "Filesystems", description: "Size and usage per mount point", height: 200, span: "full" },
    ],
  },
  {
    key: "netdata",
    label: "Netdata",
    uid: "innovera-netdata",
    slug: "netdata-performance",
    deviceMode: "single",
    deviceSource: 'up{job=~"netdata|node"}',
    defaultDevice: "localhost",
    defaultRange: "Last hour",
    description: "Live performance metrics from Netdata and Node Exporter",
    panels: [
      { id: 1, title: "CPU utilization", height: 96, span: "tile" },
      { id: 2, title: "Memory utilization", height: 96, span: "tile" },
      { id: 3, title: "System uptime", height: 96, span: "tile" },
      { id: 4, title: "CPU history", description: "CPU utilization over time", height: 300, span: "half" },
      { id: 5, title: "Memory breakdown", description: "Used, free, cached and buffered memory", height: 300, span: "half" },
      { id: 6, title: "Disk throughput", description: "Disk reads and writes", height: 280, span: "half" },
      { id: 7, title: "Network throughput", description: "Received and transmitted traffic", height: 280, span: "half" },
    ],
  },
  {
    key: "trends",
    label: "Historical Trends",
    uid: "innovera-trends",
    slug: "historical-trends",
    deviceMode: "all",
    deviceSource: ping,
    defaultRange: "Last 7 days",
    description: "Availability, traffic, and latency over days and weeks",
    panels: [
      { id: 1, title: "Overall availability", height: 96, span: "tile" },
      { id: 2, title: "Total downtime", height: 96, span: "tile" },
      { id: 3, title: "Peak throughput", height: 96, span: "tile" },
      { id: 4, title: "Average latency", height: 96, span: "tile" },
      { id: 5, title: "Availability by device", description: "Ping success per device over the range", height: 240, span: "full" },
      { id: 6, title: "Availability trend", description: "Hourly availability per device", height: 300, span: "half" },
      { id: 7, title: "Traffic trend", description: "Inbound above the axis, outbound below", height: 300, span: "half" },
      { id: 8, title: "Latency trend", description: "Ping round-trip time per device", height: 300, span: "half" },
      { id: 9, title: "Downtime by device", description: "Time without a ping reply", height: 300, span: "half" },
    ],
  },
];

export type View = {
  device: string;
  devices?: string[];
  range: TimeRange;
  light: boolean;
};

function query(
  dashboard: GrafanaDashboard,
  { device, devices, range, light }: View
) {
  const params = new URLSearchParams({
    orgId: "1",
    from: `now-${timeRanges[range]}`,
    to: "now",
    refresh: dashboard.key === "trends" ? "1m" : "10s",
    theme: light ? "light" : "dark",
  });

  const selected = device === allDevices
    ? devices === undefined
      ? ["$__all"]
      : devices.length
        ? devices
        : ["__no_matching_device__"]
    : [device];

  for (const name of selected) {
    params.append("var-device", name);
  }

  return params.toString();
}

export const panelUrl = (
  dashboard: GrafanaDashboard,
  id: number,
  view: View
) =>
  `${grafanaPath}/d-solo/${dashboard.uid}/${dashboard.slug}?${query(dashboard, view)}&panelId=${id}`;

export const dashboardUrl = (
  dashboard: GrafanaDashboard,
  view: View
) =>
  `${grafanaPath}/d/${dashboard.uid}/${dashboard.slug}?${query(dashboard, view)}`;

export const healthUrl = `${grafanaPath}/api/health`;

export const deviceListUrl = (dashboard: GrafanaDashboard) =>
  `${grafanaPath}/api/datasources/proxy/uid/prometheus/api/v1/label/device/values?match[]=${encodeURIComponent(dashboard.deviceSource)}`;

export const embedStyles = `
html, body, #reactRoot { background: transparent !important; }
[data-testid="header-container"] { display: none !important; }
section[data-testid^="data-testid Panel"] { background: transparent !important; border: 0 !important; box-shadow: none !important; }
`;