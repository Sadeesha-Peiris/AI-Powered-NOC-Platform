"use client";

import Link from "next/link";
import { useState } from "react";
import { demoDeliveries } from "../../lib/demo";
import { dateTimeFormat, percent, timeAgo } from "../../lib/format";
import { dashboards, panelUrl } from "../../lib/monitoring";
import { slaRecords, weeklyIncidentTrend, type Device } from "../../lib/ops";
import { demoMode } from "../../lib/auth";
import { IncidentTrendChart, SlaChart } from "../charts";
import { usePortal } from "../portal";
import { DetailRow, Empty, HostStatus, IncidentStatusLabel, Panel, SeverityLabel, StatTile, Status } from "../ui";
import { AlertDetails, AlertTable, sortAlerts } from "./alerts";
import { GrafanaFrame, GrafanaOffline, useGrafanaHealth } from "./monitoring";
import { slaSummary } from "./sla";

export function Dashboard() {
  const { role } = usePortal();
  if (role === "viewer") return <ExecutiveDashboard />;
  if (role === "engineer") return <EngineerDashboard />;
  return <AdminDashboard />;
}

function useOverview() {
  const { ops } = usePortal();
  const up = ops.devices.filter((item) => item.status === "UP").length;
  const down = ops.devices.filter((item) => item.status === "DOWN").length;
  const unreachable = ops.devices.filter((item) => item.status === "UNREACHABLE").length;
  const open = ops.alerts.filter((item) => item.status === "Open");
  const activeIncidents = ops.incidents.filter((item) => item.status !== "Resolved");
  return { up, down, unreachable, open, activeIncidents, total: ops.devices.length };
}

function deviceDetail(down: number, unreachable: number) {
  const parts = [down && `${down} down`, unreachable && `${unreachable} unreachable`].filter(Boolean);
  return parts.length ? parts.join(", ") : "All devices responding";
}

function AdminDashboard() {
  const { ops, data, timezone } = usePortal();
  const { up, down, unreachable, open, activeIncidents, total } = useOverview();
  const [health] = useGrafanaHealth();
  const [selected, setSelected] = useState<string | null>(null);
  const recent = sortAlerts(ops.alerts.filter((item) => item.status !== "Resolved")).slice(0, 5);
  const failed = demoDeliveries.filter((item) => item.status === "Failed").length;
  const activeUsers = data.accounts.filter((item) => item.active).length;
  const current = ops.alerts.find((item) => item.id === selected);

  return <div className="page-stack">
    <div className="stat-grid">
      <StatTile label="Devices up" value={`${up} of ${total}`} tone={up === total ? "positive" : "negative"} detail={deviceDetail(down, unreachable)} />
      <StatTile label="Open alerts" value={open.length} tone={open.some((item) => item.severity === "Critical") ? "negative" : undefined}
        detail={`${open.filter((item) => item.severity === "Critical").length} critical`} />
      <StatTile label="Active incidents" value={activeIncidents.length} detail={`${activeIncidents.filter((item) => !item.assignedTo).length} unassigned`} />
      <StatTile label="Active users" value={`${activeUsers} of ${data.accounts.length}`} detail={<Link className="panel-link inline" href="/users">Manage users</Link>} />
    </div>
    <div className="dashboard-grid">
      <Panel title="Active alerts" description="Most severe first" className="span-2" action={<Link className="panel-link inline" href="/alerts">View all alerts</Link>}>
        {recent.length ? <AlertTable alerts={recent} onSelect={setSelected} format={dateTimeFormat(timezone)} compact /> : <Empty>No active alerts.</Empty>}
      </Panel>
      <Panel title="Platform status">
        <dl className="details">
          <DetailRow label="Live metrics (Grafana)"><Status tone={health === "online" ? "positive" : health === "offline" ? "negative" : "neutral"}>{health === "online" ? "Reachable" : health === "offline" ? "Unreachable" : "Checking"}</Status></DetailRow>
          <DetailRow label="Alert emails"><Status tone={data.policy.enabled ? "positive" : "paused"}>{data.policy.enabled ? "Enabled" : "Paused"}</Status></DetailRow>
          <DetailRow label="Failed email deliveries"><Status tone={failed ? "negative" : "positive"}>{failed ? `${failed} failed` : "None"}</Status></DetailRow>
          <DetailRow label="Data source">{demoMode ? "Demo data (no backend connected)" : "Backend API"}</DetailRow>
        </dl>
        <Link className="panel-link" href="/notification-log">View notification log</Link>
      </Panel>
    </div>
    <Panel title="Device status" description="Host state from availability checks, with the result of each service check">
      <DeviceStatusTable devices={ops.devices} />
    </Panel>
    {current && <AlertDetails alert={current} close={() => setSelected(null)} />}
  </div>;
}

function EngineerDashboard() {
  const { ops, user, device, timezone, light } = usePortal();
  const { up, down, unreachable, open, total } = useOverview();
  const [health, retry] = useGrafanaHealth();
  const [selected, setSelected] = useState<string | null>(null);
  const mine = ops.incidents.filter((item) => item.assignedTo === user.id && item.status !== "Resolved");
  const current = ops.alerts.find((item) => item.id === selected);
  const network = dashboards[0];
  const traffic = network.panels.find((item) => item.id === 6)!;

  return <div className="page-stack">
    <div className="stat-grid">
      <StatTile label="Waiting for acknowledgement" value={open.length} tone={open.length ? "negative" : "positive"} detail={open.length ? "Open alerts nobody has taken yet" : "Nothing waiting"} />
      <StatTile label="My active incidents" value={mine.length} detail={mine.length ? `${mine.filter((item) => item.severity === "Critical").length} critical` : "None assigned to you"} />
      <StatTile label="Devices with problems" value={total - up} tone={total - up ? "negative" : "positive"} detail={deviceDetail(down, unreachable)} />
      <StatTile label="Critical alerts" value={ops.alerts.filter((item) => item.severity === "Critical" && item.status !== "Resolved").length} detail="Open or acknowledged" />
    </div>
    <Panel title="Waiting for acknowledgement" description="Open alerts, most severe first" action={<Link className="panel-link inline" href="/alerts">All alerts</Link>}>
      {open.length ? <AlertTable alerts={sortAlerts(open)} onSelect={setSelected} format={dateTimeFormat(timezone)} compact /> : <Empty>Every alert has been acknowledged.</Empty>}
    </Panel>
    <div className="dashboard-grid">
      <Panel title="My incidents" className="span-2" action={<Link className="panel-link inline" href="/incidents">All incidents</Link>}>
        {mine.length ? <ul className="plain-list">{mine.map((item) => <li key={item.id}>
          <Link className="table-link" href={`/incidents#${item.id}`}>{item.title}</Link>
          <small className="record-id">{item.id} · {device(item.deviceId)?.hostname} · opened {timeAgo(item.openedAt)}</small>
          <span className="inline-labels"><SeverityLabel severity={item.severity} /><IncidentStatusLabel status={item.status} /></span>
        </li>)}</ul> : <Empty>No active incidents are assigned to you.</Empty>}
      </Panel>
      <Panel title="Device problems">
        <ul className="plain-list">{ops.devices.filter((item) => item.status !== "UP" || item.services.some((svc) => svc.state !== "OK")).map((item) =>
          <li key={item.id}><strong>{item.hostname}</strong> <HostStatus state={item.status} /><small>{serviceSummary(item)}</small></li>)}</ul>
      </Panel>
    </div>
    {health === "offline" ? <GrafanaOffline retry={retry} compact /> : health === "online" &&
      <Panel title="Network traffic" description="Live from Grafana · inbound above the axis, outbound below" className="monitor-panel"
        action={<Link className="panel-link inline" href="/monitoring">Open monitoring</Link>}>
        <GrafanaFrame panel={traffic} src={panelUrl(network, traffic.id, { device: "All devices", range: "Last hour", light })} />
      </Panel>}
    {current && <AlertDetails alert={current} close={() => setSelected(null)} />}
  </div>;
}

function ExecutiveDashboard() {
  const { ops, device, timezone } = usePortal();
  const { up, down, unreachable, total, activeIncidents } = useOverview();
  const records = slaRecords(ops.devices, "This month");
  const sla = slaSummary(records);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const thisMonth = ops.incidents.filter((item) => new Date(item.openedAt) >= monthStart);
  const trend = weeklyIncidentTrend(ops.incidents);

  return <div className="page-stack">
    <div className="stat-grid">
      <StatTile label="Infrastructure health" value={`${up} of ${total} up`} tone={up === total ? "positive" : "negative"} detail={deviceDetail(down, unreachable)} />
      <StatTile label="Availability this month" value={percent(sla.average)} detail="Average across all devices" />
      <StatTile label="SLA targets met" value={`${sla.met} of ${sla.total}`} tone={sla.met === sla.total ? "positive" : "negative"} detail="This month" />
      <StatTile label="Incidents this month" value={thisMonth.length} detail={`${thisMonth.filter((item) => item.severity === "Critical").length} critical`} />
    </div>
    <div className="dashboard-grid">
      <Panel title="Incident trend" description="Incidents opened per week, by severity" className="span-2">
        <IncidentTrendChart rows={trend} timezone={timezone} />
      </Panel>
      <Panel title="Current issues" description="Incidents still being worked on">
        {activeIncidents.length ? <ul className="plain-list">{activeIncidents.map((item) => <li key={item.id}>
          <strong>{item.title}</strong>
          <small className="record-id">{item.id} · {device(item.deviceId)?.hostname} · opened {timeAgo(item.openedAt)}</small>
          <span className="inline-labels"><SeverityLabel severity={item.severity} /><IncidentStatusLabel status={item.status} /></span>
        </li>)}</ul> : <Empty>No incidents are open.</Empty>}
      </Panel>
    </div>
    <Panel title="Uptime against target" description="This month · each device compared with its SLA target"
      action={<span className="toolbar"><Link className="panel-link inline" href="/sla">SLA details</Link><Link className="panel-link inline" href="/reports">Reports</Link></span>}>
      <SlaChart records={records} hostname={(id) => device(id)?.hostname ?? id} />
    </Panel>
  </div>;
}

function serviceSummary(device: Device) {
  const problems = device.services.filter((svc) => svc.state !== "OK");
  if (!problems.length) return `All ${device.services.length} checks OK`;
  return problems.map((svc) => `${svc.name} ${svc.state}`).join(", ");
}

const stateRank = { DOWN: 0, UNREACHABLE: 1, UP: 2 };

export function DeviceStatusTable({ devices }: { devices: Device[] }) {
  const { personName } = usePortal();
  const sorted = [...devices].sort((a, b) => stateRank[a.status] - stateRank[b.status] ||
    b.services.filter((svc) => svc.state !== "OK").length - a.services.filter((svc) => svc.state !== "OK").length || a.hostname.localeCompare(b.hostname));
  return <div className="table-wrap"><table>
    <thead><tr><th>Device</th><th>Type</th><th>Host state</th><th>Service checks</th><th>Owner</th><th>Last check</th></tr></thead>
    <tbody>{sorted.map((item) => <tr key={item.id}>
      <td><strong>{item.hostname}</strong><small className="record-id">{item.ip} · {item.site}</small></td>
      <td>{item.type}</td>
      <td><HostStatus state={item.status} /></td>
      <td>{serviceSummary(item)}</td>
      <td>{personName(item.responsibleUserId)}</td>
      <td><time dateTime={item.lastCheckedAt}>{timeAgo(item.lastCheckedAt)}</time></td>
    </tr>)}</tbody>
  </table></div>;
}
