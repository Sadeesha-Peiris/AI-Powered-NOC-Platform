"use client";

import { ExternalLink, RotateCw } from "lucide-react";
import { useEffect, useState, type SyntheticEvent } from "react";
import {
  allDevices, dashboardUrl, dashboards, deviceListUrl, embedStyles, healthUrl, panelUrl, timeRanges,
  type GrafanaDashboard, type MonitoringPanel, type TimeRange,
} from "../../lib/monitoring";
import { usePortal } from "../portal";
import { Button, Panel, Select, Status } from "../ui";

type Health = "checking" | "online" | "offline";

/** Grafana availability, checked once per mount. Pages show a clear message when it is down (NFR-02). */
export function useGrafanaHealth(): [Health, () => void] {
  const [state, setState] = useState<Health>("checking");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState("checking");
    fetch(healthUrl, { signal: controller.signal, cache: "no-store" })
      .then((response) => setState(response.ok ? "online" : "offline"))
      .catch(() => { if (!controller.signal.aborted) setState("offline"); });
    return () => controller.abort();
  }, [attempt]);
  return [state, () => setAttempt((value) => value + 1)];
}

export function Monitoring() {
  const { light } = usePortal();
  const [health, retry] = useGrafanaHealth();
  const [key, setKey] = useState<GrafanaDashboard["key"]>("network");
  const dashboard = dashboards.find((item) => item.key === key)!;
  const [devices, setDevices] = useState<string[]>([]);
  const [device, setDevice] = useState(dashboard.defaultDevice ?? allDevices);
  const [range, setRange] = useState<TimeRange>(dashboard.defaultRange);

  useEffect(() => {
    if (health !== "online") return;
    const controller = new AbortController();
    fetch(deviceListUrl(dashboard), { signal: controller.signal, cache: "no-store" })
      .then((response) => response.json())
      .then((list) => { if (Array.isArray(list?.data)) setDevices(list.data); })
      .catch(() => {});
    return () => controller.abort();
  }, [dashboard, health]);

  function choose(next: GrafanaDashboard) {
    setKey(next.key);
    setDevices([]);
    setDevice(next.defaultDevice ?? allDevices);
    setRange(next.defaultRange);
  }

  if (health === "offline") return <GrafanaOffline retry={retry} />;

  const view = { device, range, light };
  const deviceOptions = dashboard.deviceMode === "all" ? [allDevices, ...devices] : devices.length ? devices : [device];
  const frame = (item: MonitoringPanel) => <GrafanaFrame key={`${dashboard.key}-${item.id}`} panel={item} src={panelUrl(dashboard, item.id, view)} />;

  return <div className="monitoring">
    <div className="tabs" role="tablist" aria-label="Dashboards">
      {dashboards.map((item) => <button key={item.key} role="tab" aria-selected={item.key === key} className={item.key === key ? "tab active" : "tab"} onClick={() => choose(item)}>{item.label}</button>)}
    </div>
    <p className="muted">{dashboard.description}</p>
    <div className="monitor-toolbar">
      <div className="filters">
        <Select label="Device" value={device} options={deviceOptions} onChange={setDevice} />
        <Select label="Time range" value={range} options={Object.keys(timeRanges)} onChange={(value) => setRange(value as TimeRange)} />
      </div>
      <div className="toolbar">
        <Status tone={health === "online" ? "positive" : "neutral"}>{health === "online" ? `Live · updates every ${dashboard.key === "trends" ? "minute" : "10 s"}` : "Connecting"}</Status>
        <a className="button secondary" href={dashboardUrl(dashboard, view)} target="_blank" rel="noreferrer">Open in Grafana <ExternalLink size={16} strokeWidth={1.5} /></a>
      </div>
    </div>
    {health === "online" && <>
      <div className="metric-grid">{dashboard.panels.filter((item) => item.span === "tile").map((item) =>
        <section key={`${dashboard.key}-${item.id}`} className="metric-tile"><h2>{item.title}</h2>{frame(item)}</section>
      )}</div>
      <div className="monitor-grid">{dashboard.panels.filter((item) => item.span !== "tile").map((item) =>
        <Panel key={`${dashboard.key}-${item.id}`} title={item.title} description={item.description} className={`monitor-panel ${item.span}`}>{frame(item)}</Panel>
      )}</div>
    </>}
  </div>;
}

export function GrafanaOffline({ retry, compact = false }: { retry: () => void; compact?: boolean }) {
  return <Panel title="Live metrics are unavailable" description="Grafana is not reachable. The monitoring stack is stopped or still starting.">
    {!compact && <>
      <p className="muted">Start it from the repository root, then try again:</p>
      <pre className="command">cd monitoring && docker compose up -d</pre>
    </>}
    <div className="form-actions"><Button onClick={retry}><RotateCw size={16} strokeWidth={1.5} /> Try again</Button></div>
  </Panel>;
}

export function GrafanaFrame({ panel, src }: { panel: MonitoringPanel; src: string }) {
  function styleFrame(event: SyntheticEvent<HTMLIFrameElement>) {
    try {
      const doc = event.currentTarget.contentDocument;
      if (!doc || doc.getElementById("innovera-embed")) return;
      const style = doc.createElement("style");
      style.id = "innovera-embed";
      style.textContent = embedStyles;
      doc.head.append(style);
    } catch {}
  }
  return <iframe className="grafana-frame" title={panel.title} src={src} height={panel.height} loading="lazy" onLoad={styleFrame} />;
}
