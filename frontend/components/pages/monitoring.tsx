"use client";

import { RotateCw } from "lucide-react";
import { useEffect, useMemo, useState, type SyntheticEvent } from "react";
import {
  allDevices, dashboards, deviceListUrl, embedStyles, healthUrl, panelUrl, timeRanges,
  type GrafanaDashboard, type MonitoringPanel, type TimeRange,
} from "../../lib/monitoring";
import { deviceApi, type Device, type LiveStatus } from "../../lib/devices";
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

  const testMode = process.env.NEXT_PUBLIC_MONITORING_MODE === "test";

  const [key, setKey] = useState<GrafanaDashboard["key"]>("network");
  const dashboard = dashboards.find((item) => item.key === key)!;
  const netdataDashboard = dashboards.find((item) => item.key === "netdata")!;
  const visibleDashboards = dashboards.filter((item) => item.key !== "netdata");

  const [inventory, setInventory] = useState<Device[]>([]);
  const [live, setLive] = useState<LiveStatus[]>([]);
  const [inventoryState, setInventoryState] = useState<"loading" | "ready" | "error">("loading");

  const [targets, setTargets] = useState<Partial<Record<GrafanaDashboard["key"], string[]>>>({});
  const [targetState, setTargetState] = useState<"loading" | "ready" | "partial" | "error">("loading");

  const [device, setDevice] = useState(allDevices);
  const [range, setRange] = useState<TimeRange>("Last hour");
  const [search, setSearch] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);

  useEffect(() => {
    if (testMode) {
      setInventoryState("ready");
      return;
    }

    let active = true;
    let busy = false;

    async function loadInventory() {
      if (busy) return;
      busy = true;

      try {
        const list = await deviceApi.list();

        if (!Array.isArray(list)) {
          throw new Error("Invalid inventory data");
        }

        if (!active) return;

        setInventory(list);

        setInventoryState("ready");

        const statuses = await deviceApi.liveDevices().catch(() => []);

        if (active) setLive(statuses);
      } catch {
        if (active) {
          setInventory([]);
          setLive([]);
          setInventoryState("error");
        }
      } finally {
        busy = false;
      }
    }

    void loadInventory();

    const timer = window.setInterval(loadInventory, 15000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [testMode, refreshVersion]);

  useEffect(() => {
    if (health !== "online") return;

    const controller = new AbortController();
    let busy = false;

    setTargetState("loading");

    const sources = dashboard.key === "system"
      ? [netdataDashboard, dashboard]
      : [dashboard];

    async function loadTargets() {
      if (busy) return;
      busy = true;

      try {
        const results = await Promise.allSettled(sources.map(async (source) => {
          const response = await fetch(deviceListUrl(source), {
            signal: controller.signal,
            cache: "no-store",
          });

          if (!response.ok) throw new Error("Monitoring source unavailable");

          const list = await response.json();

          if (!Array.isArray(list?.data)) {
            throw new Error("Invalid monitoring data");
          }

          return {
            key: source.key,
            devices: list.data.filter((value: unknown): value is string =>
              typeof value === "string"
            ),
          };
        }));

        if (controller.signal.aborted) return;

        const discovered: Partial<Record<GrafanaDashboard["key"], string[]>> = {};
        let failures = 0;

        for (const result of results) {
          if (result.status === "fulfilled") {
            discovered[result.value.key] = result.value.devices;
          } else {
            failures++;
          }
        }

        setTargets(discovered);

        if (failures < results.length) {
          setCheckedAt(Date.now());
        }

        setTargetState(
          failures === results.length
            ? "error"
            : failures > 0 ? "partial" : "ready"
        );
      } finally {
        busy = false;
      }
    }

    void loadTargets();

    const timer = window.setInterval(loadTargets, 15000);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [health, dashboard, netdataDashboard, refreshVersion]);

  const targetNames = useMemo(() => {
    return dashboard.key === "system"
      ? [...new Set([...(targets.netdata ?? []), ...(targets.system ?? [])])]
      : (targets[dashboard.key] ?? []);
  }, [dashboard, targets]);

  const registeredNames = useMemo(() => {
    if (testMode) return targetNames;

    return [...new Set(
      inventory.filter((item) => {
        if (key === "system") return item.device_type === "SERVER";
        if (key === "device") return item.device_type !== "SERVER";
        return true;
      }).map((item) => item.name)
    )].sort();
  }, [inventory, key, testMode, targetNames]);

  const available = targetNames.filter((name) => registeredNames.includes(name));

  const options = useMemo(() => {
    return dashboard.deviceMode === "all"
      ? [allDevices, ...registeredNames]
      : registeredNames;
  }, [dashboard, registeredNames]);

  useEffect(() => {
    setDevice((current) =>
      options.includes(current) ? current : (options[0] ?? "")
    );
  }, [options]);

  function choose(next: GrafanaDashboard) {
    if (next.key === key) return;

    setTargets({});
    setSearch("");
    setTargetState("loading");
    setDevice(next.deviceMode === "all" ? allDevices : "");
    setKey(next.key);
  }

  const filteredOptions = options.filter((name) =>
    name === device ||
    name === allDevices ||
    name.toLowerCase().includes(search.toLowerCase())
  );

  const selectedDevice = inventory.find((item) => item.name === device);

  const sharedDevice = selectedDevice && !available.includes(device)
    ? inventory.find((item) =>
        item.id !== selectedDevice.id &&
        item.ip_address === selectedDevice.ip_address &&
        item.collector_id === selectedDevice.collector_id &&
        item.device_type === selectedDevice.device_type &&
        available.includes(item.name)
      )
    : undefined;

  const metricDevice = sharedDevice?.name ?? device;

  const activeDashboard =
    dashboard.key === "system" && targets.netdata?.includes(metricDevice)
      ? netdataDashboard
      : dashboard;
  const selectedStatus = live.find((item) => item.id === selectedDevice?.id);

  const availability =
    selectedStatus?.data_status === "STALE"
      ? "STALE"
      : selectedStatus?.status ?? "UNKNOWN";

  const view = { device: metricDevice, devices: available, range, light };

  const hasData = available.length > 0 &&
    (device === allDevices || available.includes(metricDevice));

  const loading = health !== "online" ||
    targetState === "loading" || inventoryState === "loading";

  const unavailable =
    targetState === "error" || inventoryState === "error";

  const frame = (item: MonitoringPanel) => (
    <GrafanaFrame
      key={`${activeDashboard.key}-${item.id}-${refreshVersion}`}
      panel={item}
      src={panelUrl(activeDashboard, item.id, view)}
    />
  );

  if (health === "offline") return <GrafanaOffline retry={retry} />;

  return <div className="monitoring">
    <div className="tabs" role="tablist" aria-label="Monitoring views">
      {visibleDashboards.map((item) => (
        <button key={item.key}
          role="tab"
          aria-selected={item.key === key}
          className={item.key === key ? "tab active" : "tab"}
          onClick={() => choose(item)}>
          {item.label}
        </button>
      ))}
    </div>

    <p className="muted">{dashboard.description}</p>

    {testMode && (
      <p className="muted">Simulated test environment</p>
    )}

    <div className="monitor-toolbar">
      <div className="filters">
        <input type="search"
          className="input"
          aria-label="Search devices"
          placeholder="Search devices..."
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />

        {filteredOptions.length > 0 && (
          <Select label="Device"
            value={device}
            options={filteredOptions}
            onChange={setDevice}
          />
        )}

        <Select label="Time range"
          value={range}
          options={Object.keys(timeRanges)}
          onChange={(value) => setRange(value as TimeRange)}
        />
      </div>

      <div className="toolbar">
        <Status tone={!loading && !unavailable && hasData && targetState === "ready" ? "positive" : "neutral"}>
          {loading ? "Connecting"
            : unavailable ? "Data unavailable"
            : targetState === "partial" ? "Some sources unavailable"
            : hasData ? "Monitoring active"
            : "No metrics"}
        </Status>

        <button type="button"
          className="button secondary"
          onClick={() => setRefreshVersion((value) => value + 1)}>
          <RotateCw size={16} strokeWidth={1.5} /> Refresh
        </button>
      </div>
    </div>

    {checkedAt && (
      <p className="muted">
        Monitoring targets checked at {new Date(checkedAt).toLocaleTimeString()}
      </p>
    )}

    {!testMode && selectedDevice && (
      <p className="muted">
        Nagios availability: <strong>{availability}</strong>
        {selectedStatus?.last_check
          ? ` | Last check: ${new Date(selectedStatus.last_check).toLocaleString()}`
          : ""}
      </p>
    )}

    {sharedDevice && (
      <p className="muted">
        Shared host performance metrics: {sharedDevice.name}
      </p>
    )}

    {loading && <p className="muted">Loading monitoring information...</p>}

    {!loading && unavailable && (
      <Panel children={null}
        title="Monitoring data unavailable"
        description="Unable to retrieve monitoring or inventory information."
      />
    )}

    {!loading && !unavailable && !hasData && (
      <Panel children={null}
        title="No data available"
        description="Performance monitoring is not available for the selected device."
      />
    )}

    {!loading && !unavailable && hasData && <>
      <div className="metric-grid">
        {activeDashboard.panels.filter((item) => item.span === "tile").map((item) =>
          <section key={`${activeDashboard.key}-${item.id}`} className="metric-tile">
            <h2>{item.title}</h2>{frame(item)}
          </section>
        )}
      </div>

      <div className="monitor-grid">
        {activeDashboard.panels.filter((item) => item.span !== "tile").map((item) =>
          <Panel key={`${activeDashboard.key}-${item.id}`}
            title={item.title}
            description={item.description}
            className={`monitor-panel ${item.span}`}>
            {frame(item)}
          </Panel>
        )}
      </div>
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
