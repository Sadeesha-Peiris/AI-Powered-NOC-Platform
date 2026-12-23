"use client";

import { useEffect, useState, type FormEvent } from "react";
import { authFetch } from "../../lib/auth";
import type { Device } from "../../lib/devices";
import { usePortal } from "../portal";
import { Button, Modal } from "../ui";

type PerformanceSettings = {
  target_address: string | null;
  snmp_enabled: boolean;
  netdata_enabled: boolean;
  node_enabled: boolean;
  snmp_port: number;
  netdata_port: number;
  node_port: number;
};

const sources = [
  {
    label: "SNMP",
    enabled: "snmp_enabled",
    port: "snmp_port",
    description: "Network equipment and interface metrics",
  },
  {
    label: "Netdata",
    enabled: "netdata_enabled",
    port: "netdata_port",
    description: "Server and network performance metrics",
  },
  {
    label: "Node Exporter",
    enabled: "node_enabled",
    port: "node_port",
    description: "System, disk and network metrics",
  },
] as const;

export function PerformanceSettingsForm({
  device,
  back,
  close,
}: {
  device: Device;
  back: () => void;
  close: () => void;
}) {
  const { notify } = usePortal();

  const [settings, setSettings] = useState<PerformanceSettings | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const endpoint = `/api/devices/${device.id}/performance`;

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const response = await authFetch(endpoint);

        if (!response.ok) throw new Error("Unable to load performance settings.");

        const data = await response.json();

        if (!cancelled) setSettings(data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load settings.");
        }
      }
    }

    void load();

    return () => { cancelled = true; };
  }, [endpoint]);

  async function submit(event: FormEvent) {
    event.preventDefault();

    if (!settings || busy) return;

    setBusy(true);
    setError("");

    try {
      const response = await authFetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings),
      });

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(data?.error || "Unable to save performance settings.");
      }

      notify("Performance settings saved.");
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Performance monitoring" close={() => {
      if (!busy) close();
    }}>
      <form className="edit-form" onSubmit={submit}>
        <strong>{device.name}</strong>

        {settings && <>
          <label>
            Monitoring address
            <input
              disabled={busy}
              placeholder={device.ip_address}
              value={settings.target_address ?? ""}
              onChange={e => setSettings({
                ...settings,
                target_address: e.target.value || null
              })}
            />
            <small className="muted">
              Leave empty to use the device IP. For localhost, enter its
              reachable network address.
            </small>
          </label>

          {sources.map(source => (
            <div key={source.enabled} style={{ display: "grid", gap: 8 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox"
                  checked={settings[source.enabled]}
                  disabled={busy}
                  onChange={e => setSettings({
                    ...settings,
                    [source.enabled]: e.target.checked
                  })}
                />
                <strong>{source.label}</strong>
              </label>

              <small className="muted">{source.description}</small>

              {settings[source.enabled] && (
                <label>
                  Port
                  <input
                    type="number"
                    required
                    min={1}
                    max={65535}
                    disabled={busy}
                    value={settings[source.port]}
                    onChange={e => setSettings({
                      ...settings,
                      [source.port]: Number(e.target.value)
                    })}
                  />
                </label>
              )}
            </div>
          ))}

          <p className="muted">
            Enable only sources that are configured and reachable.
            Saved targets are applied through automatic synchronization.
          </p>
        </>}

        {!settings && !error && <p>Loading settings...</p>}
        {error && <p className="error" role="alert">{error}</p>}

        <div className="dialog-actions">
          <Button onClick={back} disabled={busy}>Back</Button>
          <Button onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="primary"
            disabled={!settings || busy}>
            {busy ? "Saving..." : "Save settings"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
