"use client";

import { createContext, useContext } from "react";
import type { Account, AdminData, Role } from "../lib/demo";
import type { Device, Incident, IncidentStatus, OpsData, Severity } from "../lib/ops";
import type { Permission } from "../lib/permissions";
import type { SessionUser } from "../lib/auth";

export type NewIncident = { title: string; severity: Severity; deviceId: string; assignedTo?: string; alertIds: string[]; note?: string };
export type IncidentChange = { status?: IncidentStatus; assignedTo?: string };

export type Portal = {
  user: SessionUser;
  role: Role;
  can: (permission: Permission) => boolean;
  data: AdminData;
  ops: OpsData;
  timezone: string;
  light: boolean;
  /** Display name for an account id, "System" for automated entries. */
  personName: (id?: string) => string;
  device: (id: string) => Device | undefined;
  /** Accounts that can own incidents (active administrators and engineers). */
  assignees: Account[];
  saveAdmin: (next: AdminData, message: string) => void;
  acknowledgeAlert: (alertId: string) => void;
  createIncident: (incident: NewIncident) => Incident;
  updateIncident: (incidentId: string, change: IncidentChange, note?: string) => void;
  notify: (text: string) => void;
};

export const PortalContext = createContext<Portal | null>(null);

export function usePortal() {
  const portal = useContext(PortalContext);
  if (!portal) throw new Error("usePortal must be used inside the portal shell");
  return portal;
}
