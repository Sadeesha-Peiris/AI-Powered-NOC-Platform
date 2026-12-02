"use client";

import { Download, Printer } from "lucide-react";
import { useState } from "react";
import { dateTimeFormat, duration, percent } from "../../lib/format";
import { downtimeMinutes, severities, slaMet, slaPeriods, slaRecords, type SlaPeriod } from "../../lib/ops";
import { usePortal } from "../portal";
import { AlertStatusLabel, Button, Empty, IncidentStatusLabel, Panel, Select, SeverityLabel, StatTile } from "../ui";
import { SlaTable, slaSummary } from "./sla";

const reportTypes = ["Availability and SLA", "Incident summary", "Alert history"] as const;
type ReportType = typeof reportTypes[number];

export function periodWindow(period: SlaPeriod, now = new Date()) {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  if (period === "This month") return { from: monthStart, to: now };
  if (period === "Last month") return { from: new Date(now.getFullYear(), now.getMonth() - 1, 1), to: monthStart };
  return { from: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000), to: now };
}

/** CSV cell: quoted, with formula-like values neutralised so spreadsheets don't execute them. */
function cell(value: string | number | undefined) {
  let text = value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function download(filename: string, rows: (string | number | undefined)[][]) {
  const csv = rows.map((row) => row.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function Reports() {
  const { ops, device, personName, can, timezone, data, user } = usePortal();
  const [type, setType] = useState<ReportType>("Availability and SLA");
  const [period, setPeriod] = useState<SlaPeriod>("This month");
  const format = dateTimeFormat(timezone);
  const day = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: timezone });
  const { from, to } = periodWindow(period);
  const inRange = (iso: string) => { const time = new Date(iso); return time >= from && time < to; };
  const host = (id: string) => device(id)?.hostname ?? id;
  const generated = new Date();

  const records = slaRecords(ops.devices, period);
  const sla = slaSummary(records);
  const incidents = ops.incidents.filter((item) => inRange(item.openedAt));
  const alerts = ops.alerts.filter((item) => inRange(item.triggeredAt)).sort((a, b) => b.triggeredAt.localeCompare(a.triggeredAt));
  const recurring = Object.entries(incidents.reduce<Record<string, number>>((acc, item) => ({ ...acc, [item.deviceId]: (acc[item.deviceId] ?? 0) + 1 }), {}))
    .filter(([, count]) => count > 1);
  const resolveMinutes = (openedAt: string, resolvedAt?: string) => resolvedAt ? (new Date(resolvedAt).getTime() - new Date(openedAt).getTime()) / 60_000 : undefined;

  const source = type === "Availability and SLA" ? "Availability checks (Nagios ping and service checks)" : type === "Incident summary" ? "Incident records" : "Monitoring alerts from Nagios, Prometheus and Grafana";
  const slug = type.toLowerCase().replace(/[^a-z]+/g, "-");

  function exportCsv() {
    const header = [[`${data.tenant.name} · ${type}`], [`Period: ${period} (${day.format(from)} to ${day.format(to)})`], [`Generated: ${format.format(generated)} by ${user.name}`], [`Source: ${source}`], []];
    if (type === "Availability and SLA") {
      download(`${slug}-${period.toLowerCase().replace(/ /g, "-")}.csv`, [...header,
        ["Device", "Type", "Site", "Uptime %", "Target %", "Downtime (min)", "SLA"],
        ...records.map((item) => { const d = device(item.deviceId); return [d?.hostname, d?.type, d?.site, item.uptimePercent.toFixed(2), item.targetPercent.toFixed(1), downtimeMinutes(item), slaMet(item) ? "Met" : "Missed"]; })]);
    } else if (type === "Incident summary") {
      download(`${slug}-${period.toLowerCase().replace(/ /g, "-")}.csv`, [...header,
        ["Incident", "Title", "Device", "Severity", "Status", "Assigned to", "Opened", "Resolved", "Time to resolve (min)"],
        ...incidents.map((item) => [item.id, item.title, host(item.deviceId), item.severity, item.status, personName(item.assignedTo),
          format.format(new Date(item.openedAt)), item.resolvedAt ? format.format(new Date(item.resolvedAt)) : "", resolveMinutes(item.openedAt, item.resolvedAt)?.toFixed(0)])]);
    } else {
      download(`${slug}-${period.toLowerCase().replace(/ /g, "-")}.csv`, [...header,
        ["Alert", "Triggered", "Device", "Service", "Severity", "Status", "Source", "Message", "Acknowledged by", "Acknowledged at"],
        ...alerts.map((item) => [item.id, format.format(new Date(item.triggeredAt)), host(item.deviceId), item.service, item.severity, item.status, item.source, item.message,
          item.acknowledgedBy ? personName(item.acknowledgedBy) : "", item.acknowledgedAt ? format.format(new Date(item.acknowledgedAt)) : ""])]);
    }
  }

  return <div className="page-stack">
    <div className="report-toolbar no-print">
      <div className="filters">
        <Select label="Report" value={type} options={reportTypes} onChange={(value) => setType(value as ReportType)} />
        <Select label="Period" value={period} options={slaPeriods} onChange={(value) => setPeriod(value as SlaPeriod)} />
      </div>
      {can("reports.export") && <div className="toolbar">
        <Button onClick={() => window.print()}><Printer size={16} strokeWidth={1.5} /> Print or save as PDF</Button>
        <Button variant="primary" onClick={exportCsv}><Download size={16} strokeWidth={1.5} /> Download CSV</Button>
      </div>}
    </div>

    <article className="report">
      <header className="report-header">
        <p className="muted">{data.tenant.name} · Network operations report</p>
        <h2>{type}</h2>
        <dl className="report-meta">
          <div><dt>Period</dt><dd>{period}: {day.format(from)} to {day.format(to)}</dd></div>
          <div><dt>Source</dt><dd>{source}</dd></div>
          <div><dt>Generated</dt><dd>{format.format(generated)} ({timezone})</dd></div>
        </dl>
      </header>

      {type === "Availability and SLA" && <>
        <div className="stat-grid">
          <StatTile label="Average availability" value={percent(sla.average)} />
          <StatTile label="SLA targets met" value={`${sla.met} of ${sla.total}`} tone={sla.met === sla.total ? "positive" : "negative"} />
          <StatTile label="Total downtime" value={duration(sla.downtime)} />
          <StatTile label="Devices" value={sla.total} />
        </div>
        <Panel title="Availability by device"><SlaTable records={records} /></Panel>
      </>}

      {type === "Incident summary" && <>
        <div className="stat-grid">
          <StatTile label="Incidents" value={incidents.length} />
          {severities.map((level) => <StatTile key={level} label={level} value={incidents.filter((item) => item.severity === level).length} />)}
        </div>
        <Panel title="Recurring problems" description="Devices with more than one incident in this period">
          {recurring.length ? <ul className="plain-list">{recurring.map(([id, count]) => <li key={id}><strong>{host(id)}</strong> · {count} incidents</li>)}</ul>
            : <p className="muted">No device had more than one incident.</p>}
        </Panel>
        <Panel title="Incidents">
          {incidents.length ? <div className="table-wrap"><table>
            <thead><tr><th>Incident</th><th>Severity</th><th>Status</th><th>Assigned to</th><th>Opened</th><th>Time to resolve</th></tr></thead>
            <tbody>{incidents.map((item) => {
              const minutes = resolveMinutes(item.openedAt, item.resolvedAt);
              return <tr key={item.id}>
                <td><strong>{item.title}</strong><small className="record-id">{item.id} · {host(item.deviceId)}</small></td>
                <td><SeverityLabel severity={item.severity} /></td>
                <td><IncidentStatusLabel status={item.status} /></td>
                <td>{personName(item.assignedTo)}</td>
                <td><time dateTime={item.openedAt}>{format.format(new Date(item.openedAt))}</time></td>
                <td>{minutes === undefined ? "Not resolved" : duration(minutes)}</td>
              </tr>;
            })}</tbody>
          </table></div> : <Empty>No incidents were opened in this period.</Empty>}
        </Panel>
      </>}

      {type === "Alert history" && <Panel title="Alerts" description={`${alerts.length} alerts`}>
        {alerts.length ? <div className="table-wrap"><table>
          <thead><tr><th>Severity</th><th>Alert</th><th>Source</th><th>Triggered</th><th>Status</th></tr></thead>
          <tbody>{alerts.map((item) => <tr key={item.id}>
            <td><SeverityLabel severity={item.severity} /></td>
            <td><strong>{item.message}</strong><small className="record-id">{item.id} · {host(item.deviceId)}{item.service ? ` · ${item.service}` : ""}</small></td>
            <td>{item.source}</td>
            <td><time dateTime={item.triggeredAt}>{format.format(new Date(item.triggeredAt))}</time></td>
            <td><AlertStatusLabel status={item.status} /></td>
          </tr>)}</tbody>
        </table></div> : <Empty>No alerts were raised in this period.</Empty>}
      </Panel>}
    </article>
  </div>;
}
