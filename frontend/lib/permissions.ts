// Permission matrix for the three SRS roles (section 2.2).
// The portal uses it to hide navigation and guard routes. The backend must enforce the same
// matrix on every protected operation (FR-02, NFR-06); hiding UI is not access control.
import type { Role } from "./demo";

export const permissionLabels = {
  "dashboard.view": "View role dashboard",
  "monitoring.view": "View live monitoring and metrics",
  "devices.view": "View device inventory",
"devices.manage": "Manage devices and services",
  "collectors.manage": "Manage monitoring collectors",
  "alerts.view": "View and filter alerts",
  "alerts.acknowledge": "Acknowledge alerts",
  "incidents.view": "View incidents",
  "incidents.manage": "Create, assign and update incidents",
  "sla.view": "View uptime and SLA",
  "reports.view": "View reports",
  "reports.export": "Download reports",
  "users.manage": "Manage users and roles",
  "tenant.manage": "Manage tenant settings",
  "notifications.manage": "Manage notification settings and log",
} as const;

export type Permission = keyof typeof permissionLabels;

const all = Object.keys(permissionLabels) as Permission[];

export const rolePermissions: Record<Role, readonly Permission[]> = {
  admin: all,
  engineer: [
    "dashboard.view",
    "monitoring.view",
    "devices.view",
    "devices.manage",
    "collectors.manage",
    "alerts.view",
    "alerts.acknowledge",
    "incidents.view",
    "incidents.manage",
    "sla.view"
  ],
  viewer: [
    "dashboard.view",
    "monitoring.view",
    "devices.view",
    "sla.view",
    "reports.view",
    "reports.export"
  ],
};

export const can = (role: Role | undefined, permission: Permission) => Boolean(role && rolePermissions[role].includes(permission));
