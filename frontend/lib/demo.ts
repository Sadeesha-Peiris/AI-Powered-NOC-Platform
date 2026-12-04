export const roles = {
  admin: "System Administrator",
  engineer: "Network Operations Engineer",
  viewer: "Management Viewer",
} as const;

export type Role = keyof typeof roles;
export type Account = { id: string; name: string; email: string; role: Role; active: boolean };

export const demoAccounts: Account[] = [
  { id: "usr-01", name: "NOC Admin", email: "admin@innovera.online", role: "admin", active: true },
  { id: "usr-02", name: "Ops Engineer 01", email: "perera@innovera.online", role: "engineer", active: true },
  { id: "usr-03", name: "Operations Lead", email: "lead@innovera.online", role: "viewer", active: true },
  { id: "usr-04", name: "Former Operator", email: "operator@innovera.online", role: "engineer", active: false },
];

export const tenantTimezones = ["Asia/Colombo", "Asia/Singapore", "UTC", "Europe/London", "America/New_York"] as const;
export const demoTenant = {
  name: "Innovera",
  slug: "innovera",
  email: "admin@innovera.online",
  timezone: "Asia/Colombo" as typeof tenantTimezones[number],
};
export type Tenant = typeof demoTenant;

export const demoPolicy = {
  enabled: true,
  sender: "Innovera NOC",
  replyTo: "admin@innovera.online",
};
export type NotificationPolicy = typeof demoPolicy;

export type Delivery = {
  id: string;
  alert: string;
  subject: string;
  recipient: string;
  recipientType: "Tenant admin" | "Device owner";
  timestamp: string;
  status: "Sent" | "Failed";
  error?: string;
};

export const demoDeliveries: Delivery[] = [
  { id: "NTF-0084", alert: "ALT-0042", subject: "Critical alert: EDGE-SWITCH-03 unreachable", recipient: "admin@innovera.online", recipientType: "Tenant admin", timestamp: "2026-11-20T09:02:00Z", status: "Sent" },
  { id: "NTF-0083", alert: "ALT-0042", subject: "Critical alert: EDGE-SWITCH-03 unreachable", recipient: "network@innovera.online", recipientType: "Device owner", timestamp: "2026-11-20T09:01:00Z", status: "Failed", error: "The mail server timed out while accepting the message." },
  { id: "NTF-0082", alert: "ALT-0040", subject: "Critical alert: DB-SERVER-01 service timeout", recipient: "database@innovera.online", recipientType: "Device owner", timestamp: "2026-11-20T08:29:00Z", status: "Sent" },
  { id: "NTF-0081", alert: "ALT-0040", subject: "Critical alert: DB-SERVER-01 service timeout", recipient: "admin@innovera.online", recipientType: "Tenant admin", timestamp: "2026-11-20T08:28:00Z", status: "Sent" },
];

export const demoData = { accounts: demoAccounts, tenant: demoTenant, policy: demoPolicy };
export type AdminData = typeof demoData;
