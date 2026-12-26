"use client";

import Link from "next/link";
import { Activity, AlertTriangle, CheckCircle2, RadioTower, RefreshCw, Server } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { deviceApi, type Collector, type Device, type LiveStatus } from "../../lib/devices";
import { connectMonitoringRealtime, type MonitoringConnection } from "../../lib/monitoring-realtime";
import { usePortal } from "../portal";
import { Panel } from "../ui";
import { useGrafanaHealth } from "./monitoring";

type HostState = "UP" | "DOWN" | "UNREACHABLE" | "STALE" | "UNKNOWN";
type CheckCounts = { ok: number; warning: number; critical: number; unknown: number; stale: number };
type DeviceRow = { device: Device; live?: LiveStatus; state: HostState };

const hostColors: Record<HostState, string> = {
  UP: "ok", DOWN: "bad", UNREACHABLE: "warn", STALE: "muted", UNKNOWN: "muted",
};

function hostState(live?: LiveStatus): HostState {
  if (!live) return "UNKNOWN";
  if (live.data_status === "STALE") return "STALE";
  if (live.data_status !== "LIVE") return "UNKNOWN";
  const status = String(live.status).toUpperCase();
  return status === "UP" || status === "DOWN" || status === "UNREACHABLE" ? status : "UNKNOWN";
}

function countChecks(checks: LiveStatus[]): CheckCounts {
  const result: CheckCounts = { ok: 0, warning: 0, critical: 0, unknown: 0, stale: 0 };
  for (const item of checks) {
    if (item.data_status === "STALE") result.stale++;
    else if (item.data_status !== "LIVE") result.unknown++;
    else {
      switch (String(item.status).toUpperCase()) {
        case "OK": result.ok++; break;
        case "WARNING": result.warning++; break;
        case "CRITICAL": result.critical++; break;
        default: result.unknown++;
      }
    }
  }
  return result;
}

function formatTime(value: string | null | undefined) {
  if (!value) return "Not checked";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not checked" : date.toLocaleString();
}

function Stat({ label, value, detail, icon, tone = "neutral", href }: {
  label: string; value: ReactNode; detail: string; icon: ReactNode; tone?: string; href?: string;
}) {
  const body = <>
    <div className="noc-live-stat-title"><span>{label}</span>{icon}</div>
    <div className={"noc-live-stat-value noc-tone-" + tone}>{value}</div>
    <div className="noc-live-stat-detail">{detail}</div>
  </>;
  return href ? <Link className="noc-live-stat noc-live-stat-link" href={href}>{body}</Link> :
    <div className="noc-live-stat">{body}</div>;
}

function Breakdown({ items, unavailable, empty }: {
  items: { label: string; value: number; tone: string }[];
  unavailable: boolean; empty: string;
}) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (unavailable) return <p className="muted">Monitoring data unavailable or loading.</p>;
  if (!total) return <p className="muted">{empty}</p>;
  return <div className="noc-breakdown">
    <div className="noc-segments" role="img" aria-label={items.map(item => item.label + ": " + item.value).join(", ")}>
      {items.filter(item => item.value > 0).map(item =>
        <span key={item.label} className={"noc-fill-" + item.tone} style={{ flexGrow: item.value }} />
      )}
    </div>
    <div className="noc-breakdown-rows">
      {items.map(item => <div className="noc-breakdown-row" key={item.label}>
        <span><i className={"noc-dot noc-fill-" + item.tone} />{item.label}</span>
        <strong>{item.value}</strong>
      </div>)}
    </div>
  </div>;
}

export function Dashboard() {
  const { can } = usePortal();
  const canDevices = can("devices.view");
  const canCollectors = can("collectors.manage");
  const canMonitoring = can("monitoring.view");
  const [rows, setRows] = useState<DeviceRow[] | null>(null);
  const [collectors, setCollectors] = useState<Collector[] | null>(null);
  const [checks, setChecks] = useState<Record<number, CheckCounts | null> | null>(null);
  const [deviceError, setDeviceError] = useState(false);
  const [collectorError, setCollectorError] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [connection, setConnection] = useState<MonitoringConnection>("connecting");
  const [metrics] = useGrafanaHealth();
  const refreshRef = useRef<() => void>(() => {});

  useEffect(() => {
    let active = true;
    let working = false;
    let pending = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;

    async function refresh() {
      if (!active) return;
      if (working) { pending = true; return; }
      working = true;
      setRefreshing(true);
      try {
        const [inventory, statuses, sources] = await Promise.allSettled([
          deviceApi.list(), deviceApi.liveDevices(), deviceApi.collectors(),
        ]);
        if (!active) return;

        if (sources.status === "fulfilled" && Array.isArray(sources.value)) {
          setCollectors(sources.value);
          setCollectorError(false);
        } else {
          setCollectors(null);
          setCollectorError(true);
        }

        if (inventory.status !== "fulfilled" || statuses.status !== "fulfilled" || !Array.isArray(inventory.value) || !Array.isArray(statuses.value)) {
          setRows(null);
          setChecks(null);
          setDeviceError(true);
        } else {
          const liveById = new Map(statuses.value.map(item => [String(item.id), item]));
          const next = inventory.value.map(device => {
            const live = liveById.get(String(device.id));
            return { device, live, state: hostState(live) };
          });
          // Retrieve existing service status records in bounded batches.
          // A failed request represents unavailable data, not zero failures.
          const result: Record<number, CheckCounts | null> = {};
          for (let offset = 0; offset < next.length; offset += 8) {
            if (!active) return;
            const batch = next.slice(offset, offset + 8);
            const responses = await Promise.allSettled(batch.map(row =>
              deviceApi.liveServices(row.device.id)
            ));
            responses.forEach((response, index) => {
              result[batch[index].device.id] = response.status === "fulfilled" && Array.isArray(response.value)
                ? countChecks(response.value) : null;
            });
          }
          if (active) { setRows(next); setChecks(result); setDeviceError(false); }
        }
        if (active) setCheckedAt(new Date().toISOString());
      } catch {
        if (active) {
          setRows(null); setChecks(null); setCollectors(null);
          setDeviceError(true); setCollectorError(true);
        }
      } finally {
        working = false;
        if (active) {
          setRefreshing(false);
          if (pending) {
            pending = false;
            schedule();
          }
        }
      }
    }

    function schedule() {
      clearTimeout(debounce);
      debounce = setTimeout(() => { void refresh(); }, 500);
    }

    refreshRef.current = () => { void refresh(); };
    void refresh();
    const disconnect = connectMonitoringRealtime(schedule, state => {
      if (active) setConnection(state);
    });
    const interval = window.setInterval(schedule, 15000);
    window.addEventListener("focus", schedule);
    return () => {
      active = false;
      disconnect();
      clearTimeout(debounce);
      window.clearInterval(interval);
      window.removeEventListener("focus", schedule);
      refreshRef.current = () => {};
    };
  }, []);

  const counts = { UP: 0, DOWN: 0, UNREACHABLE: 0, STALE: 0, UNKNOWN: 0 };
  for (const row of rows ?? []) counts[row.state]++;
  const online = collectors?.filter(item => String(item.status) === "ONLINE").length ?? 0;
  const checkTotals: CheckCounts = { ok: 0, warning: 0, critical: 0, unknown: 0, stale: 0 };
  let missingChecks = 0;
  for (const row of rows ?? []) {
    const item = checks?.[row.device.id];
    if (!item) { missingChecks++; continue; }
    checkTotals.ok += item.ok;
    checkTotals.warning += item.warning;
    checkTotals.critical += item.critical;
    checkTotals.unknown += item.unknown;
    checkTotals.stale += item.stale;
  }
  const affected = (rows ?? []).filter(row => {
    const services = checks?.[row.device.id];
    return row.state !== "UP" ||
      Boolean(services && (services.warning || services.critical || services.unknown || services.stale));
  }).sort((a, b) => {
    const priority: Record<HostState, number> = { DOWN: 0, UNREACHABLE: 1, STALE: 2, UNKNOWN: 3, UP: 4 };
    return priority[a.state] - priority[b.state] || a.device.name.localeCompare(b.device.name);
  });

  return <div className="page-stack noc-live-dashboard">
    <div className="noc-dashboard-toolbar">
      <div aria-live="polite">
        <span className={"noc-dot " + (connection === "live" ? "noc-fill-ok" : "noc-fill-muted")} />
        {connection === "live" ? "Live updates connected" : "Automatic refresh every 15 seconds"}
        {checkedAt && <small>Last refresh: {formatTime(checkedAt)}</small>}
      </div>
      <button type="button" className="button secondary" disabled={refreshing} onClick={() => refreshRef.current()}>
        <RefreshCw size={16} />{refreshing ? "Refreshing" : "Refresh"}
      </button>
    </div>
    {deviceError && <div className="noc-dashboard-warning" role="status">Device inventory or live status is unavailable. No demo values are substituted.</div>}
    {collectorError && <div className="noc-dashboard-warning" role="status">Collector status is unavailable.</div>}
    <div className="noc-live-stat-grid">
      <Stat label="Total devices" value={rows?.length ?? "—"} detail="Registered monitoring inventory" icon={<Server size={18} />} href={canDevices ? "/devices" : undefined} />
      <Stat label="Devices up" value={rows ? counts.UP : "—"} tone={rows && counts.UP > 0 ? "ok" : "neutral"} detail={rows ? counts.STALE + counts.UNKNOWN + " stale or unknown" : "Live checks unavailable"} icon={<CheckCircle2 size={18} />} href={canDevices ? "/devices" : undefined} />
      <Stat label="Devices not responding" value={rows ? counts.DOWN + counts.UNREACHABLE : "—"} tone={rows && counts.DOWN + counts.UNREACHABLE > 0 ? "bad" : "neutral"} detail={rows ? counts.DOWN + " down · " + counts.UNREACHABLE + " unreachable" : "Live checks unavailable"} icon={<AlertTriangle size={18} />} href={canDevices ? "/devices" : undefined} />
      <Stat label="Collectors online" value={collectors ? online + " / " + collectors.length : "—"} tone={collectors && collectors.length > 0 ? online === collectors.length ? "ok" : "warn" : "neutral"} detail="Registered collector connections" icon={<RadioTower size={18} />} href={canCollectors ? "/collectors" : undefined} />
    </div>
    <div className="noc-live-two-col">
      <Panel title="Device health" action={canDevices ? <Link className="panel-link inline" href="/devices">Device Inventory</Link> : undefined}>
        <Breakdown unavailable={!rows} empty="No devices registered." items={[
          { label: "Up", value: counts.UP, tone: "ok" },
          { label: "Down", value: counts.DOWN, tone: "bad" },
          { label: "Unreachable", value: counts.UNREACHABLE, tone: "warn" },
          { label: "Stale", value: counts.STALE, tone: "muted" },
          { label: "Unknown", value: counts.UNKNOWN, tone: "unknown" },
        ]} />
      </Panel>
      <Panel title="Service checks" description="Latest reported availability checks">
        <Breakdown unavailable={!rows || !checks || (rows.length > 0 && missingChecks === rows.length)} empty="No service checks reported." items={[
          { label: "OK", value: checkTotals.ok, tone: "ok" },
          { label: "Warning", value: checkTotals.warning, tone: "warn" },
          { label: "Critical", value: checkTotals.critical, tone: "bad" },
          { label: "Stale", value: checkTotals.stale, tone: "muted" },
          { label: "Unknown", value: checkTotals.unknown, tone: "unknown" },
        ]} />
        {rows && missingChecks > 0 && <p className="muted noc-dashboard-note">Service data unavailable or loading for {missingChecks} device(s).</p>}
      </Panel>
    </div>
    {canDevices && <Panel title="Requires attention" description="Devices with failed, stale or unknown checks" action={<Link className="panel-link inline" href="/devices">View inventory</Link>}>
      {!rows ? <p className="muted">Device status unavailable.</p> :
        affected.length === 0 ? <p className="muted">{rows.length === 0 ? "No devices registered." : "No issues in the checks currently available."}</p> :
        <div className="table-wrap"><table>
          <thead><tr><th>Device</th><th>Host state</th><th>Service checks requiring attention</th><th>Last host check</th></tr></thead>
          <tbody>{affected.slice(0, 8).map(row => {
            const svc = checks?.[row.device.id];
            const problems = svc ? svc.warning + svc.critical + svc.unknown + svc.stale : null;
            return <tr key={row.device.id}>
              <td><strong>{row.device.name}</strong><small className="record-id">{row.device.ip_address} · {row.device.device_type}</small></td>
              <td><span className={"noc-state noc-tone-" + hostColors[row.state]}><i className={"noc-dot noc-fill-" + hostColors[row.state]} />{row.state}</span></td>
              <td>{svc ? problems + " · " + svc.warning + " warning, " + svc.critical + " critical, " + (svc.unknown + svc.stale) + " stale/unknown" : "Not available"}</td>
              <td>{formatTime(row.live?.last_check)}</td>
            </tr>;
          })}</tbody>
        </table></div>}
      {affected.length > 8 && <p className="muted noc-dashboard-note">Showing 8 of {affected.length} affected devices. See Device Inventory for all results.</p>}
    </Panel>}
    <div className="noc-live-two-col">
      <Panel title="Collector health" action={canCollectors ? <Link className="panel-link inline" href="/collectors">Manage collectors</Link> : undefined}>
        <Breakdown unavailable={!collectors} empty="No collectors registered." items={[
          { label: "Online", value: online, tone: "ok" },
          { label: "Delayed", value: collectors?.filter(item => String(item.status) === "DELAYED").length ?? 0, tone: "warn" },
          { label: "Offline", value: collectors?.filter(item => String(item.status) === "OFFLINE").length ?? 0, tone: "bad" },
          { label: "Pending / disabled / other", value: collectors?.filter(item => !["ONLINE", "DELAYED", "OFFLINE"].includes(String(item.status))).length ?? 0, tone: "muted" },
        ]} />
      </Panel>
      <Panel title="Platform status" action={canMonitoring ? <Link className="panel-link inline" href="/monitoring">Network monitoring</Link> : undefined}>
        <div className="noc-breakdown-rows">
          <div className="noc-breakdown-row"><span><Activity size={15} />Device status API</span><strong className={"noc-tone-" + (deviceError ? "bad" : rows ? "ok" : "muted")}>{deviceError ? "Unavailable" : rows ? "Reachable" : "Checking"}</strong></div>
          <div className="noc-breakdown-row"><span><RadioTower size={15} />Collector status API</span><strong className={"noc-tone-" + (collectorError ? "bad" : collectors ? "ok" : "muted")}>{collectorError ? "Unavailable" : collectors ? "Reachable" : "Checking"}</strong></div>
          <div className="noc-breakdown-row"><span><Activity size={15} />Metrics dashboard</span><strong className={"noc-tone-" + (metrics === "online" ? "ok" : metrics === "offline" ? "bad" : "muted")}>{metrics === "online" ? "Reachable" : metrics === "offline" ? "Unavailable" : "Checking"}</strong></div>
        </div>
        <p className="muted noc-dashboard-note">Detailed traffic, system performance and historical metrics are in Network Monitoring.</p>
      </Panel>
    </div>
  </div>;
}
