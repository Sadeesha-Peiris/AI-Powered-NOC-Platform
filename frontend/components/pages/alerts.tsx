"use client";

import Link from "next/link";
import { useState } from "react";
import { dateTimeFormat, timeAgo } from "../../lib/format";
import { alertStatuses, severities, type Alert, type Severity } from "../../lib/ops";
import { usePortal } from "../portal";
import { AlertStatusLabel, Button, DetailRow, Empty, Modal, Panel, SearchFilter, Select, SeverityLabel } from "../ui";
import { IncidentForm } from "./incidents";

const severityRank: Record<Severity, number> = { Critical: 0, Major: 1, Minor: 2 };
const active = "Open or acknowledged";

/** Open first, then acknowledged, then resolved; within each, most severe and newest first. */
export function sortAlerts(alerts: Alert[]) {
  const statusRank = { Open: 0, Acknowledged: 1, Resolved: 2 };
  return [...alerts].sort((a, b) => statusRank[a.status] - statusRank[b.status] || severityRank[a.severity] - severityRank[b.severity] ||
    b.triggeredAt.localeCompare(a.triggeredAt));
}

export function Alerts() {
  const { ops, device, timezone } = usePortal();
  const [search, setSearch] = useState("");
  const [severity, setSeverity] = useState("All severities");
  const [status, setStatus] = useState(active);
  const [deviceId, setDeviceId] = useState("all");
  const [selected, setSelected] = useState<string | null>(null);
  const query = search.trim().toLowerCase();
  const format = dateTimeFormat(timezone);

  const alerts = sortAlerts(ops.alerts.filter((alert) =>
    (severity === "All severities" || alert.severity === severity) &&
    (status === "All statuses" || (status === active ? alert.status !== "Resolved" : alert.status === status)) &&
    (deviceId === "all" || alert.deviceId === deviceId) &&
    `${alert.id} ${alert.message} ${alert.service ?? ""} ${device(alert.deviceId)?.hostname ?? ""}`.toLowerCase().includes(query)));
  const current = ops.alerts.find((alert) => alert.id === selected);
  const counts = severities.map((level) => `${ops.alerts.filter((alert) => alert.severity === level && alert.status === "Open").length} ${level.toLowerCase()}`);

  return <Panel title="Monitoring alerts" description={`Open: ${counts.join(", ")}`}>
    <div className="filters">
      <SearchFilter label="Search alerts" placeholder="Alert, device, or service" value={search} onChange={setSearch} />
      <Select label="Filter by severity" value={severity} options={["All severities", ...severities]} onChange={setSeverity} />
      <Select label="Filter by status" value={status} options={[active, "All statuses", ...alertStatuses]} onChange={setStatus} />
      <Select label="Filter by device" value={deviceId} options={[{ value: "all", label: "All devices" }, ...ops.devices.map((item) => ({ value: item.id, label: item.hostname }))]} onChange={setDeviceId} />
    </div>
    <AlertTable alerts={alerts} onSelect={setSelected} format={format} />
    {!alerts.length && <Empty>No alerts match these filters.</Empty>}
    {current && <AlertDetails alert={current} close={() => setSelected(null)} />}
  </Panel>;
}

export function AlertTable({ alerts, onSelect, format, compact = false }: {
  alerts: Alert[]; onSelect: (id: string) => void; format: Intl.DateTimeFormat; compact?: boolean;
}) {
  const { device, can, acknowledgeAlert, personName } = usePortal();
  return <div className="table-wrap alert-table"><table>
    <thead><tr><th>Severity</th><th>Alert</th>{!compact && <th>Source</th>}<th>Triggered</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
    <tbody>{alerts.map((alert) => {
      const host = device(alert.deviceId);
      return <tr key={alert.id}>
        <td className="col-severity"><SeverityLabel severity={alert.severity} /></td>
        <td className="col-alert"><strong>{alert.message}</strong><small className="record-id">{alert.id} · {host?.hostname ?? alert.deviceId}{alert.service ? ` · ${alert.service}` : ""}</small></td>
        {!compact && <td className="col-source">{alert.source}</td>}
        <td className="col-time"><time dateTime={alert.triggeredAt} title={format.format(new Date(alert.triggeredAt))}>{timeAgo(alert.triggeredAt)}</time></td>
        <td className="col-status"><AlertStatusLabel status={alert.status} />{alert.acknowledgedBy && alert.status === "Acknowledged" && <small>by {personName(alert.acknowledgedBy)}</small>}</td>
        <td className="row-actions">
          {alert.status === "Open" && can("alerts.acknowledge") && <button className="table-link" aria-label={`Acknowledge ${alert.id}`} onClick={() => acknowledgeAlert(alert.id)}>Acknowledge</button>}
          <button className="table-link" aria-label={`View details for ${alert.id}`} onClick={() => onSelect(alert.id)}>Details</button>
        </td>
      </tr>;
    })}</tbody>
  </table></div>;
}

export function AlertDetails({ alert, close }: { alert: Alert; close: () => void }) {
  const { device, can, acknowledgeAlert, personName, timezone } = usePortal();
  const [creating, setCreating] = useState(false);
  const host = device(alert.deviceId);
  const format = dateTimeFormat(timezone);

  if (creating) {
    return <Modal title={`New incident from ${alert.id}`} close={close}>
      <IncidentForm initial={{ title: `${host?.hostname ?? "Device"}: ${alert.message}`, severity: alert.severity, deviceId: alert.deviceId, alertIds: [alert.id] }}
        onCancel={() => setCreating(false)} onDone={close} />
    </Modal>;
  }

  return <Modal title={`Alert ${alert.id}`} close={close}>
    <p><strong>{alert.message}</strong></p>
    <dl className="details">
      <DetailRow label="Severity"><SeverityLabel severity={alert.severity} /></DetailRow>
      <DetailRow label="Status"><AlertStatusLabel status={alert.status} /></DetailRow>
      <DetailRow label="Device">{host ? `${host.hostname} · ${host.ip}` : alert.deviceId}</DetailRow>
      {host && <DetailRow label="Location">{host.site}</DetailRow>}
      {alert.service && <DetailRow label="Service">{alert.service}</DetailRow>}
      <DetailRow label="Source">{alert.source}</DetailRow>
      {alert.observed && <DetailRow label="Observed">{alert.observed}</DetailRow>}
      {alert.threshold && <DetailRow label="Threshold">{alert.threshold}</DetailRow>}
      <DetailRow label="Triggered at">{format.format(new Date(alert.triggeredAt))}</DetailRow>
      {alert.acknowledgedAt && <DetailRow label="Acknowledged">{personName(alert.acknowledgedBy)} · {format.format(new Date(alert.acknowledgedAt))}</DetailRow>}
      {alert.resolvedAt && <DetailRow label="Resolved at">{format.format(new Date(alert.resolvedAt))}</DetailRow>}
      {host?.responsibleUserId && <DetailRow label="Device owner">{personName(host.responsibleUserId)}</DetailRow>}
      {alert.incidentId && <DetailRow label="Incident">{can("incidents.view") ? <Link className="table-link" href={`/incidents#${alert.incidentId}`}>{alert.incidentId}</Link> : alert.incidentId}</DetailRow>}
    </dl>
    <div className="dialog-actions">
      {!alert.incidentId && alert.status !== "Resolved" && can("incidents.manage") && <Button onClick={() => setCreating(true)}>Create incident</Button>}
      {alert.status === "Open" && can("alerts.acknowledge") && <Button variant="primary" onClick={() => acknowledgeAlert(alert.id)}>Acknowledge</Button>}
      <Button onClick={close}>Close</Button>
    </div>
  </Modal>;
}
