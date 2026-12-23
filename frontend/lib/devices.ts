export const deviceTypes = [
  "ROUTER", "SWITCH", "FIREWALL", "SERVER", "OTHER"
] as const;

export const checkTypes = [
  "ICMP", "SNMP", "TCP", "SSH", "HTTP", "HTTPS", "OTHER"
] as const;

export type DeviceType = typeof deviceTypes[number];
export type CheckType = typeof checkTypes[number];
export type ConfigSource = "EXTERNAL" | "PORTAL";

export const managedCheckTypes: readonly CheckType[] = [
  "ICMP", "TCP", "SSH", "HTTP", "HTTPS"
];

export type MonitoringSettings = {
  check_interval_seconds: number;
  retry_interval_seconds: number;
  max_check_attempts: number;
};

export type ServiceSettings = {
  check_interval_seconds: number | null;
  retry_interval_seconds: number | null;
  max_check_attempts: number | null;
};

export type DeviceInput = {
  name: string;
  ip_address: string;
  device_type: DeviceType;
  collector_id: string;
};

export type Device = DeviceInput & MonitoringSettings & {
  id: number;
  config_source: ConfigSource;
  status: string;
  last_checked_at: string | null;
};

export type ServiceInput = {
  name: string;
  check_type: CheckType;
  port: number | null;
};

export type Service = ServiceInput & ServiceSettings & {
  id: number;
  device_id: number;
  config_source: ConfigSource;
  status: string;
};

export type LiveStatus = {
  id: number;
  status: string;
  data_status: string;
  state_type: string | null;
  current_attempt: number | null;
  max_attempts: number | null;
  last_check: string | null;
  next_check: string | null;
  plugin_output: string | null;
};

export type Collector = {
  collector_id: string;
  status: "ONLINE" | "DELAYED" | "OFFLINE" | "PENDING" | "DISABLED";
  display_name?: string;
  location?: string;
  enabled?: boolean;
  heartbeat_age_seconds: number | null;
  last_seen_at: string | null;
  host_count: number;
  service_count: number;
  matched_host_count: number;
  matched_service_count: number;
};

async function request<T>(
  path: string,
  method = "GET",
  body?: unknown
): Promise<T> {
  const response = await fetch(`/monitoring-api${path}`, {
    method,
    cache: "no-store",
    headers: body !== undefined
      ? { "Content-Type": "application/json" }
      : undefined,
    body: body !== undefined
      ? JSON.stringify(body)
      : undefined,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(
      data?.error || `Request failed (${response.status})`
    );
  }

  return response.json() as Promise<T>;
}

export const deviceApi = {
  list: () => request<Device[]>("/devices"),

  create: (body: DeviceInput) =>
    request<Device>("/devices", "POST", {
      ...body,
      config_source: "PORTAL",
    }),

  update: (id: number, body: DeviceInput) =>
    request<Device>(`/devices/${id}`, "PUT", body),

  remove: (id: number) =>
    request<{ success: boolean }>(
      `/devices/${id}`, "DELETE"
    ),

  services: (id: number) =>
    request<Service[]>(`/devices/${id}/services`),

  createService: (id: number, body: ServiceInput) =>
    request<Service>(
      `/devices/${id}/services`, "POST", body
    ),

  updateService: (
    id: number, serviceId: number, body: ServiceInput
  ) =>
    request<Service>(
      `/devices/${id}/services/${serviceId}`,
      "PUT", body
    ),

  removeService: (id: number, serviceId: number) =>
    request<{ success: boolean }>(
      `/devices/${id}/services/${serviceId}`,
      "DELETE"
    ),

  liveDevices: () =>
    request<LiveStatus[]>("/live/devices"),

  liveServices: (id: number) =>
    request<LiveStatus[]>(`/live/devices/${id}/services`),

  collectors: () =>
    request<Collector[]>("/collectors"),

  updateSettings: (
    id: number, body: MonitoringSettings
  ) =>
    request<Device>(
      `/devices/${id}/settings`, "PUT", body
    ),

  updateServiceSettings: (
    id: number, serviceId: number, body: ServiceSettings
  ) =>
    request<Service>(
      `/devices/${id}/services/${serviceId}/settings`,
      "PUT", body
    ),
};