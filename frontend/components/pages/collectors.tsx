"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Plus, Pencil, KeyRound, Trash2, Copy, RefreshCw } from "lucide-react";
import { authFetch, demoMode } from "../../lib/auth";
import { deviceApi, type Collector } from "../../lib/devices";
import { usePortal } from "../portal";
import { Panel, Empty } from "../ui";

type ManagedCollector = {
  collector_id: string;
  display_name: string;
  location: string;
  enabled: boolean;
};

type CollectorKey = ManagedCollector & {
  authentication_key: string;
};

type CollectorForm = {
  collector_id: string;
  display_name: string;
  location: string;
};

const emptyForm: CollectorForm = {
  collector_id: "",
  display_name: "",
  location: "",
};

async function request<T>(
  path = "",
  method = "GET",
  body?: unknown
): Promise<T> {
  const response = await authFetch(`/api/collectors/manage${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(data?.error || `Request failed (${response.status})`);
  }

  return data as T;
}

export function Collectors() {
  const { can } = usePortal();
  const allowed = can("collectors.manage");

  const [collectors, setCollectors] = useState<ManagedCollector[]>([]);
  const [health, setHealth] = useState<Collector[]>([]);
  const [form, setForm] = useState<CollectorForm>(emptyForm);
  const [editing, setEditing] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [keyInfo, setKeyInfo] = useState<CollectorKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    if (!allowed || demoMode) return;

    try {
      const [registered, statuses] = await Promise.all([
        request<ManagedCollector[]>(),
        deviceApi.collectors(),
      ]);

      setCollectors(registered);
      setHealth(statuses);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load collectors.");
    } finally {
      setLoading(false);
    }
  }, [allowed]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  function openAdd() {
    setEditing(null);
    setForm(emptyForm);
    setError("");
    setFormOpen(true);
  }

  function openEdit(row: ManagedCollector) {
    setEditing(row.collector_id);
    setForm({
      collector_id: row.collector_id,
      display_name: row.display_name,
      location: row.location,
    });
    setError("");
    setFormOpen(true);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");

    try {
      if (editing) {
        await request(`/${encodeURIComponent(editing)}`, "PUT", form);
        setNotice("Collector updated.");
      } else {
        const created = await request<CollectorKey>("", "POST", form);
        setKeyInfo(created);
        setNotice("Collector registered.");
      }

      setFormOpen(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save collector.");
    } finally {
      setBusy(false);
    }
  }

  async function rotate(row: ManagedCollector) {
    if (!window.confirm(
      `Regenerate the authentication key for ${row.display_name}? The previous key will stop working immediately.`
    )) return;

    setBusy(true);
    setError("");

    try {
      const result = await request<CollectorKey>(
        `/${encodeURIComponent(row.collector_id)}/rotate-key`,
        "POST"
      );

      setKeyInfo(result);
      setNotice("Authentication key regenerated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to regenerate key.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: ManagedCollector) {
    if (!window.confirm(
      `Remove ${row.display_name}? This disables its authentication key and preserves its monitoring history.`
    )) return;

    setBusy(true);
    setError("");

    try {
      await request(`/${encodeURIComponent(row.collector_id)}`, "DELETE");
      setNotice("Collector disabled.");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to remove collector.");
    } finally {
      setBusy(false);
    }
  }

  async function copyKey() {
    if (!keyInfo) return;

    try {
      await navigator.clipboard.writeText(keyInfo.authentication_key);
      setNotice("Authentication key copied.");
    } catch {
      setNotice("Select the key and copy it manually.");
    }
  }

  if (!allowed || demoMode) {
    return (
      <Panel title="Collector management unavailable">
        <p>Sign in with an authenticated administrator or network engineer account.</p>
      </Panel>
    );
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="muted" role="status">{notice}</p>}

      {keyInfo && (
        <Panel title="Collector authentication key"
          description={`Save this key securely for ${keyInfo.display_name}. It will not be shown again.`}>
          <div style={{ display: "grid", gap: 12 }}>
            <input readOnly value={keyInfo.authentication_key}
              aria-label="Collector authentication key" />

            <div style={{ display: "flex", gap: 8 }}>
              <button className="button secondary" onClick={copyKey}>
                <Copy size={16} /> Copy key
              </button>
              <button className="button secondary"
                onClick={() => setKeyInfo(null)}>
                Done
              </button>
            </div>

            <h3>Connect the collector</h3>
            <ol>
              <li>Install Nagios and the NOC collector forwarders on the collector server.</li>
              <li>Configure the reachable collector API address.</li>
              <li>Save this authentication key in the collector key file.</li>
              <li>Start the collector services and check its connection status.</li>
            </ol>
          </div>
        </Panel>
      )}

      {formOpen && (
        <Panel title={editing ? "Edit collector" : "Add collector"}>
          <form onSubmit={save} style={{ display: "grid", gap: 12 }}>
            <label>
              Collector ID
              <input required disabled={!!editing}
                pattern="[a-z0-9][a-z0-9_-]{0,62}"
                placeholder="branch-office-01"
                value={form.collector_id}
                onChange={e => setForm({ ...form, collector_id: e.target.value })} />
            </label>
            <label>
              Collector name
              <input required maxLength={100}
                placeholder="Branch office collector"
                value={form.display_name}
                onChange={e => setForm({ ...form, display_name: e.target.value })} />
            </label>
            <label>
              Location (optional)
              <input maxLength={200}
                placeholder="Colombo office"
                value={form.location}
                onChange={e => setForm({ ...form, location: e.target.value })} />
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="button secondary"
                onClick={() => setFormOpen(false)} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {editing ? "Save changes" : "Register collector"}
              </button>
            </div>
          </form>
        </Panel>
      )}

      <Panel title="Registered collectors"
        description="Manage collector connections, locations and authentication."
        action={
          <div style={{ display: "flex", gap: 8 }}>
            <button className="button secondary"
              onClick={() => void refresh()}>
              <RefreshCw size={16} /> Refresh
            </button>
            <button className="button primary"
              disabled={busy || !!keyInfo}
              onClick={openAdd}>
              <Plus size={16} /> Add collector
            </button>
          </div>
        }>
        {loading ? <p>Loading collectors...</p> :
          !collectors.length ? <Empty>No collectors registered.</Empty> :
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Collector</th>
                  <th>Location</th>
                  <th>Status</th>
                  <th>Matched devices</th>
                  <th>Matched services</th>
                  <th>Last heartbeat</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {collectors.map(row => {
                  const live = health.find(
                    item => item.collector_id === row.collector_id
                  );

                  const status = !row.enabled
                    ? "DISABLED"
                    : live?.status || "PENDING";

                  return (
                    <tr key={row.collector_id}>
                      <td>
                        <strong>{row.display_name}</strong>
                        {row.display_name !== row.collector_id &&
                          <div className="muted">{row.collector_id}</div>}
                      </td>
                      <td>{row.location || "-"}</td>
                      <td>
                        <span className={`status collector-${status.toLowerCase()}`}>
                          {status}
                        </span>
                      </td>
                      <td>{live?.matched_host_count ?? 0}/{live?.host_count ?? 0}</td>
                      <td>{live?.matched_service_count ?? 0}/{live?.service_count ?? 0}</td>
                      <td>{live?.heartbeat_age_seconds == null
                        ? "Not connected"
                        : `${live.heartbeat_age_seconds} sec ago`}</td>
                      <td>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button className="button secondary"
                            title="Edit collector"
                            aria-label="Edit collector"
                            disabled={busy || !!keyInfo}
                            onClick={() => openEdit(row)}>
                            <Pencil size={16} />
                          </button>
                          <button className="button secondary"
                            title="Regenerate key"
                            aria-label="Regenerate key"
                            disabled={!row.enabled || busy || !!keyInfo}
                            onClick={() => void rotate(row)}>
                            <KeyRound size={16} />
                          </button>
                          <button className="button secondary"
                            title="Remove collector"
                            aria-label="Remove collector"
                            disabled={!row.enabled || busy || !!keyInfo}
                            onClick={() => void remove(row)}>
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>}
      </Panel>
    </div>
  );
}
