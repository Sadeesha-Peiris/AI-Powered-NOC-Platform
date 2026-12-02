"use client";

// Shared UI components used by every portal page (NFR-01: consistent navigation, tables and labels).
import { ChevronDown, Search, X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import type { AlertStatus, HostState, IncidentStatus, ServiceState, Severity } from "../lib/ops";

export function Button({ children, onClick, variant = "secondary", type = "button", disabled = false, label }: {
  children: ReactNode; onClick?: () => void; variant?: "primary" | "secondary"; type?: "button" | "submit"; disabled?: boolean; label?: string;
}) {
  return <button className={`button ${variant}`} onClick={onClick} type={type} disabled={disabled} aria-label={label}>{children}</button>;
}

export type Tone = "positive" | "negative" | "paused" | "neutral";

/** Colored dot plus a text label, so state is never shown by color alone (SRS 6.1). */
export function Status({ children, tone }: { children: ReactNode; tone: Tone }) {
  return <span className={`status ${tone}`}>{children}</span>;
}

const hostTone: Record<HostState, Tone> = { UP: "positive", DOWN: "negative", UNREACHABLE: "paused" };
const serviceTone: Record<ServiceState, Tone> = { OK: "positive", WARNING: "paused", CRITICAL: "negative", UNKNOWN: "neutral" };
const severityTone: Record<Severity, Tone> = { Critical: "negative", Major: "paused", Minor: "neutral" };
const alertTone: Record<AlertStatus, Tone> = { Open: "negative", Acknowledged: "paused", Resolved: "positive" };
const incidentTone: Record<IncidentStatus, Tone> = { Open: "negative", Investigating: "paused", Resolved: "positive" };

export const HostStatus = ({ state }: { state: HostState }) => <Status tone={hostTone[state]}>{state}</Status>;
export const ServiceStatus = ({ state }: { state: ServiceState }) => <Status tone={serviceTone[state]}>{state}</Status>;
export const SeverityLabel = ({ severity }: { severity: Severity }) => <span className={`severity ${severity.toLowerCase()}`}>{severity}</span>;
export const AlertStatusLabel = ({ status }: { status: AlertStatus }) => <Status tone={alertTone[status]}>{status}</Status>;
export const IncidentStatusLabel = ({ status }: { status: IncidentStatus }) => <Status tone={incidentTone[status]}>{status}</Status>;

export function Panel({ title, description, action, children, className = "" }: {
  title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={`panel ${className}`}>
    <header className="panel-heading"><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</header>
    {children}
  </section>;
}

export function StatTile({ label, value, detail, tone }: { label: string; value: ReactNode; detail?: ReactNode; tone?: Tone }) {
  return <section className="stat-tile">
    <h2>{label}</h2>
    <p className={`stat-value ${tone ?? ""}`}>{value}</p>
    {detail && <p className="stat-detail">{detail}</p>}
  </section>;
}

export function Modal({ title, children, close, wide = false }: { title: string; children: ReactNode; close: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className={`dialog ${wide ? "wide" : ""}`} aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); close(); }} onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="dialog-inner"><header><h2 id="dialog-title">{title}</h2><button className="icon-button" aria-label="Close dialog" onClick={close}><X size={16} strokeWidth={1.5} /></button></header>{children}</div>
  </dialog>;
}

export function Select({ label, value, options, onChange }: {
  label: string; value: string; options: readonly (string | { value: string; label: string })[]; onChange: (value: string) => void;
}) {
  return <span className="select-wrap"><select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
    {options.map((item) => typeof item === "string" ? <option key={item}>{item}</option> : <option key={item.value} value={item.value}>{item.label}</option>)}
  </select><ChevronDown size={16} strokeWidth={1.5} aria-hidden="true" /></span>;
}

export function SearchFilter({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) {
  return <label className="search"><Search size={16} strokeWidth={1.5} /><input aria-label={label} type="search" placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="detail-row"><dt>{label}</dt><dd>{children}</dd></div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
