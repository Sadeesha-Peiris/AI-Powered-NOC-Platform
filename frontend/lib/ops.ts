// Operational data for the portal: devices, alerts, incidents and SLA records.
// Shapes follow the SRS data dictionary (section 5.2) and the shared alert format (FR-15).
// Until the backend exists, the portal uses this demo data, generated relative to "now".

export type HostState = "UP" | "DOWN" | "UNREACHABLE";
export type ServiceState = "OK" | "WARNING" | "CRITICAL" | "UNKNOWN";
export type Severity = "Critical" | "Major" | "Minor";
export type AlertStatus = "Open" | "Acknowledged" | "Resolved";
export type IncidentStatus = "Open" | "Investigating" | "Resolved";
export type AlertSource = "Nagios" | "Prometheus" | "Grafana";
export type CheckType = "ICMP" | "SNMP" | "SSH" | "TCP" | "HTTP" | "HTTPS" | "Metrics";
export type DeviceType = "Router" | "Switch" | "Server" | "Firewall" | "Access point";

export const severities: Severity[] = ["Critical", "Major", "Minor"];
export const alertStatuses: AlertStatus[] = ["Open", "Acknowledged", "Resolved"];
export const incidentStatuses: IncidentStatus[] = ["Open", "Investigating", "Resolved"];

export type Service = { id: string; name: string; checkType: CheckType; state: ServiceState; lastCheckedAt: string; output: string };

export type Device = {
  id: string; hostname: string; ip: string; type: DeviceType; site: string;
  status: HostState; lastCheckedAt: string; responsibleUserId?: string; services: Service[];
};

export type Alert = {
  id: string; deviceId: string; service?: string; severity: Severity; status: AlertStatus;
  source: AlertSource; message: string; observed?: string; threshold?: string; triggeredAt: string;
  acknowledgedBy?: string; acknowledgedAt?: string; resolvedAt?: string; incidentId?: string;
};

export type IncidentUpdate = { at: string; by: string; text: string };

export type Incident = {
  id: string; title: string; severity: Severity; status: IncidentStatus; deviceId: string;
  assignedTo?: string; openedAt: string; resolvedAt?: string; alertIds: string[]; updates: IncidentUpdate[];
};

export type OpsData = { version: number; devices: Device[]; alerts: Alert[]; incidents: Incident[] };

export const opsVersion = 1;
const system = "system";

export function createDemoOps(now = Date.now()): OpsData {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const svc = (id: string, name: string, checkType: CheckType, state: ServiceState, output: string, checked = 2): Service =>
    ({ id, name, checkType, state, output, lastCheckedAt: ago(checked) });

  const devices: Device[] = [
    { id: "dev-core-router-01", hostname: "CORE-ROUTER-01", ip: "10.20.0.1", type: "Router", site: "Colombo DC · Rack A1", status: "UP", lastCheckedAt: ago(1), responsibleUserId: "usr-02",
      services: [svc("svc-01", "Ping", "ICMP", "OK", "0.4 ms, 0% loss", 1), svc("svc-02", "Interfaces", "SNMP", "OK", "4 interfaces, 3 up"), svc("svc-03", "SSH", "SSH", "OK", "SSH-2.0 responded in 12 ms")] },
    { id: "dev-dist-switch-01", hostname: "DIST-SWITCH-01", ip: "10.20.1.1", type: "Switch", site: "Colombo DC · Rack A3", status: "UP", lastCheckedAt: ago(1), responsibleUserId: "usr-02",
      services: [svc("svc-04", "Ping", "ICMP", "OK", "0.6 ms, 0% loss", 1), svc("svc-05", "Interfaces", "SNMP", "OK", "6 interfaces, 5 up")] },
    { id: "dev-access-switch-02", hostname: "ACCESS-SWITCH-02", ip: "10.20.2.1", type: "Switch", site: "Colombo HQ · Floor 2", status: "UP", lastCheckedAt: ago(1), responsibleUserId: "usr-02",
      services: [svc("svc-06", "Ping", "ICMP", "OK", "1.3 ms, 0% loss", 1), svc("svc-07", "Interface errors", "SNMP", "WARNING", "Fa0/1: 1.9 errors/s (threshold 1/s)")] },
    { id: "dev-edge-switch-03", hostname: "EDGE-SWITCH-03", ip: "10.20.3.1", type: "Switch", site: "Colombo DC · Rack B4", status: "DOWN", lastCheckedAt: ago(1), responsibleUserId: "usr-02",
      services: [svc("svc-08", "Ping", "ICMP", "CRITICAL", "100% packet loss", 1), svc("svc-09", "Interfaces", "SNMP", "UNKNOWN", "No response to SNMP poll (timeout)")] },
    { id: "dev-ap-floor3-01", hostname: "AP-FLOOR3-01", ip: "10.20.3.21", type: "Access point", site: "Colombo HQ · Floor 3", status: "UNREACHABLE", lastCheckedAt: ago(1), responsibleUserId: "usr-02",
      services: [svc("svc-10", "Ping", "ICMP", "UNKNOWN", "Parent EDGE-SWITCH-03 is down", 1)] },
    { id: "dev-firewall-01", hostname: "FIREWALL-01", ip: "10.20.0.254", type: "Firewall", site: "Colombo DC · Rack A1", status: "UP", lastCheckedAt: ago(2), responsibleUserId: "usr-01",
      services: [svc("svc-11", "Ping", "ICMP", "OK", "0.5 ms, 0% loss"), svc("svc-12", "Management UI", "HTTPS", "OK", "HTTP 200 in 140 ms")] },
    { id: "dev-db-server-01", hostname: "DB-SERVER-01", ip: "10.20.10.15", type: "Server", site: "Colombo DC · Rack A2", status: "UP", lastCheckedAt: ago(1), responsibleUserId: "usr-02",
      services: [svc("svc-13", "Ping", "ICMP", "OK", "0.3 ms, 0% loss", 1), svc("svc-14", "PostgreSQL", "TCP", "CRITICAL", "Port 5432 open, query timed out after 30 s"), svc("svc-15", "CPU load", "Metrics", "WARNING", "CPU 88% (threshold 85%)")] },
    { id: "dev-noc-server-01", hostname: "NOC-SERVER-01", ip: "10.20.10.10", type: "Server", site: "Colombo DC · Rack A2", status: "UP", lastCheckedAt: ago(1), responsibleUserId: "usr-01",
      services: [svc("svc-16", "Ping", "ICMP", "OK", "0.2 ms, 0% loss", 1), svc("svc-17", "Grafana", "HTTPS", "OK", "HTTP 200 in 35 ms"), svc("svc-18", "Disk /", "Metrics", "OK", "62% used")] },
    { id: "dev-web-server-01", hostname: "WEB-SERVER-01", ip: "10.20.10.20", type: "Server", site: "Colombo DC · Rack A2", status: "UP", lastCheckedAt: ago(3), responsibleUserId: "usr-02",
      services: [svc("svc-19", "Website", "HTTP", "OK", "HTTP 200 in 210 ms", 3), svc("svc-20", "TLS certificate", "HTTPS", "WARNING", "Certificate expires in 12 days", 3)] },
  ];

  const alerts: Alert[] = [
    { id: "ALT-0045", deviceId: "dev-web-server-01", service: "TLS certificate", severity: "Minor", status: "Open", source: "Nagios",
      message: "TLS certificate expires in 12 days", observed: "12 days left", threshold: "< 14 days", triggeredAt: ago(185) },
    { id: "ALT-0044", deviceId: "dev-access-switch-02", service: "Interface errors", severity: "Minor", status: "Open", source: "Grafana",
      message: "Interface Fa0/1 is seeing errors", observed: "1.9 errors/s", threshold: "> 1 error/s for 5 min", triggeredAt: ago(25) },
    { id: "ALT-0043", deviceId: "dev-ap-floor3-01", service: "Ping", severity: "Critical", status: "Open", source: "Nagios",
      message: "Host unreachable: parent EDGE-SWITCH-03 is down", observed: "No route", threshold: "Parent host DOWN", triggeredAt: ago(36), incidentId: "INC-0012" },
    { id: "ALT-0042", deviceId: "dev-edge-switch-03", service: "Ping", severity: "Critical", status: "Open", source: "Nagios",
      message: "Host down: no reply to ping or SNMP", observed: "100% packet loss for 5 min", threshold: "> 50% loss for 2 min", triggeredAt: ago(38), incidentId: "INC-0012" },
    { id: "ALT-0041", deviceId: "dev-db-server-01", service: "CPU load", severity: "Major", status: "Acknowledged", source: "Prometheus",
      message: "CPU usage above 85% for 10 minutes", observed: "97%", threshold: "> 85% for 10 min", triggeredAt: ago(68),
      acknowledgedBy: "usr-02", acknowledgedAt: ago(60), incidentId: "INC-0011" },
    { id: "ALT-0040", deviceId: "dev-db-server-01", service: "PostgreSQL", severity: "Critical", status: "Acknowledged", source: "Nagios",
      message: "PostgreSQL queries time out", observed: "Response time 30 s (timeout)", threshold: "> 5 s for 3 checks", triggeredAt: ago(70),
      acknowledgedBy: "usr-02", acknowledgedAt: ago(61), incidentId: "INC-0011" },
    { id: "ALT-0039", deviceId: "dev-core-router-01", service: "Interfaces", severity: "Major", status: "Resolved", source: "Prometheus",
      message: "Uplink ge-0/0/0 utilisation above 90%", observed: "92%", threshold: "> 90% for 15 min", triggeredAt: ago(1500),
      acknowledgedBy: "usr-02", acknowledgedAt: ago(1490), resolvedAt: ago(1420) },
    { id: "ALT-0038", deviceId: "dev-firewall-01", service: "Management UI", severity: "Major", status: "Resolved", source: "Nagios",
      message: "Management UI not responding", observed: "Connection refused", threshold: "3 failed checks", triggeredAt: ago(2950),
      acknowledgedBy: "usr-01", acknowledgedAt: ago(2940), resolvedAt: ago(2880), incidentId: "INC-0010" },
    { id: "ALT-0037", deviceId: "dev-dist-switch-01", service: "Ping", severity: "Critical", status: "Resolved", source: "Nagios",
      message: "Host down: no reply to ping", observed: "100% packet loss", threshold: "> 50% loss for 2 min", triggeredAt: ago(4400),
      acknowledgedBy: "usr-02", acknowledgedAt: ago(4395), resolvedAt: ago(4372), incidentId: "INC-0009" },
    { id: "ALT-0036", deviceId: "dev-noc-server-01", service: "Disk /", severity: "Major", status: "Resolved", source: "Prometheus",
      message: "Disk / above 90% used", observed: "91%", threshold: "> 90%", triggeredAt: ago(5800),
      acknowledgedBy: "usr-01", acknowledgedAt: ago(5790), resolvedAt: ago(5700) },
  ];

  const incidents: Incident[] = [
    { id: "INC-0012", title: "EDGE-SWITCH-03 down, floor 3 access points unreachable", severity: "Critical", status: "Open", deviceId: "dev-edge-switch-03",
      assignedTo: "usr-02", openedAt: ago(37), alertIds: ["ALT-0042", "ALT-0043"],
      updates: [
        { at: ago(37), by: system, text: "Incident opened from alert ALT-0042." },
        { at: ago(36), by: system, text: "Alert ALT-0043 from the same site grouped into this incident." },
      ] },
    { id: "INC-0011", title: "DB-SERVER-01 query timeouts", severity: "Critical", status: "Investigating", deviceId: "dev-db-server-01",
      assignedTo: "usr-02", openedAt: ago(69), alertIds: ["ALT-0040", "ALT-0041"],
      updates: [
        { at: ago(69), by: system, text: "Incident opened from alert ALT-0040." },
        { at: ago(68), by: system, text: "Alert ALT-0041 from the same device grouped into this incident." },
        { at: ago(58), by: "usr-02", text: "A long-running report query is holding locks. Contacting the reporting team before cancelling it." },
      ] },
    { id: "INC-0010", title: "FIREWALL-01 management interface down", severity: "Major", status: "Resolved", deviceId: "dev-firewall-01",
      assignedTo: "usr-01", openedAt: ago(2948), resolvedAt: ago(2880), alertIds: ["ALT-0038"],
      updates: [
        { at: ago(2948), by: system, text: "Incident opened from alert ALT-0038." },
        { at: ago(2885), by: "usr-01", text: "Restarted the management service. UI responds again." },
        { at: ago(2880), by: system, text: "Recovery event received. Incident resolved." },
      ] },
    { id: "INC-0009", title: "DIST-SWITCH-01 rebooted after power event", severity: "Critical", status: "Resolved", deviceId: "dev-dist-switch-01",
      assignedTo: "usr-02", openedAt: ago(4398), resolvedAt: ago(4372), alertIds: ["ALT-0037"],
      updates: [
        { at: ago(4398), by: system, text: "Incident opened from alert ALT-0037." },
        { at: ago(4380), by: "usr-02", text: "Rack A3 PDU tripped. Facilities restored power." },
        { at: ago(4372), by: system, text: "Recovery event received. Incident resolved." },
      ] },
  ];

  return { version: opsVersion, devices, alerts, incidents };
}

// SLA records (SRS SLARecord). Uptime is measured by availability checks; values are demo data.
export type SlaPeriod = "This month" | "Last month" | "Last 90 days";
export const slaPeriods: SlaPeriod[] = ["This month", "Last month", "Last 90 days"];
export type SlaRecord = { deviceId: string; period: SlaPeriod; uptimePercent: number; targetPercent: number; periodMinutes: number };

const slaUptime: Record<string, [number, number, number]> = {
  "dev-core-router-01": [99.99, 99.97, 99.98],
  "dev-dist-switch-01": [99.95, 99.91, 99.93],
  "dev-access-switch-02": [99.93, 99.96, 99.94],
  "dev-edge-switch-03": [99.71, 99.98, 99.88],
  "dev-ap-floor3-01": [99.71, 99.40, 99.52],
  "dev-firewall-01": [99.94, 99.99, 99.97],
  "dev-db-server-01": [99.62, 99.85, 99.74],
  "dev-noc-server-01": [99.96, 99.93, 99.95],
  "dev-web-server-01": [99.90, 99.82, 99.86],
};
const slaTarget: Record<DeviceType, number> = { Router: 99.9, Switch: 99.9, Firewall: 99.9, Server: 99.5, "Access point": 99.0 };

export function slaRecords(devices: Device[], period: SlaPeriod, now = new Date()): SlaRecord[] {
  const index = slaPeriods.indexOf(period);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const periodMinutes = index === 0 ? (now.getTime() - monthStart.getTime()) / 60_000
    : index === 1 ? (monthStart.getTime() - lastMonthStart.getTime()) / 60_000 : 90 * 24 * 60;
  return devices.map((device) => ({
    deviceId: device.id, period, periodMinutes,
    uptimePercent: slaUptime[device.id]?.[index] ?? 100,
    targetPercent: slaTarget[device.type],
  }));
}

export const downtimeMinutes = (record: SlaRecord) => Math.round(record.periodMinutes * (100 - record.uptimePercent) / 100);
export const slaMet = (record: SlaRecord) => record.uptimePercent >= record.targetPercent;

// Incident counts per week (oldest first) for trend charts. The current week is counted from live incidents.
export type WeeklyIncidents = { weekStart: string; Critical: number; Major: number; Minor: number };

export function weeklyIncidentTrend(incidents: Incident[], now = new Date()): WeeklyIncidents[] {
  const history: [number, number, number][] = [[1, 2, 3], [0, 3, 2], [2, 1, 4], [1, 2, 2], [0, 1, 3], [1, 3, 1], [2, 2, 2]];
  const weekStart = (offset: number) => {
    const date = new Date(now);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7) - offset * 7);
    return date;
  };
  const current = weekStart(0);
  const thisWeek = incidents.filter((incident) => new Date(incident.openedAt) >= current);
  const rows = history.map(([Critical, Major, Minor], index) => ({ weekStart: weekStart(history.length - index).toISOString(), Critical, Major, Minor }));
  rows.push({
    weekStart: current.toISOString(),
    Critical: thisWeek.filter((item) => item.severity === "Critical").length,
    Major: thisWeek.filter((item) => item.severity === "Major").length,
    Minor: thisWeek.filter((item) => item.severity === "Minor").length,
  });
  return rows;
}
