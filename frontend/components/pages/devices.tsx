"use client";
import { CollectorStatus } from "./collector-status";
import {
  connectMonitoringRealtime,
  type MonitoringConnection,
} from "../../lib/monitoring-realtime";
import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Trash2, Settings } from "lucide-react";
import {
  deviceApi,
  type Device,
  type DeviceInput,
  type LiveStatus,
  type Collector,
} from "../../lib/devices";
import {
  Button,
  Panel,
  Status,
  StatTile,
  SearchFilter,
  Empty,
  Modal,
} from "../ui";
import { usePortal } from "../portal";
import { DeviceForm } from "./device-form";
import { DeviceServices } from "./device-services";
import { MonitoringSettingsForm } from "./monitoring-settings";

export function Devices() {
  const { can, notify } = usePortal();
  const canManage = can("devices.manage");

const [connection, setConnection] =
  useState<MonitoringConnection>("connecting");

  const [selectedDevice, setSelectedDevice] =
    useState<Device | null>(null);
  const [settingsDevice, setSettingsDevice] =
  useState<Device | null>(null);


  const [devices, setDevices] = useState<Device[]>([]);
  const [live, setLive] = useState<LiveStatus[]>([]);
  const [collectors, setCollectors] = useState<Collector[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Device | undefined>();

  const [deleting, setDeleting] = useState<Device | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const refresh = useCallback(async (silent = false) => {
  if (!silent) {
    setLoading(true);
    setError("");
  }

    try {
      const [deviceList, liveList, collectorList] =
        await Promise.all([
          deviceApi.list(),
          deviceApi.liveDevices(),
          deviceApi.collectors(),
        ]);

      setDevices(deviceList);
      setLive(liveList);
      setCollectors(collectorList);
setError("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load devices."
      );
    } finally {
  if (!silent) {
    setLoading(false);
  }
}
  }, []);

  useEffect(() => {
  void refresh();

  let pending: ReturnType<typeof setTimeout> | undefined;

  function scheduleRefresh() {
    clearTimeout(pending);

    pending = setTimeout(() => {
  void refresh(true);
}, 500);
  }

  const disconnect = connectMonitoringRealtime(
    scheduleRefresh,
    setConnection
  );

  const interval = window.setInterval(
    scheduleRefresh,
    15000
  );

  return () => {
    disconnect();
    clearTimeout(pending);
    window.clearInterval(interval);
  };
}, [refresh]);

  function getStatus(id: number) {
    const item = live.find(entry => entry.id === id);

    if (!item) return "UNKNOWN";
    if (item.data_status === "STALE") return "STALE";

    return item.status;
  }

  function openAdd() {
    setEditing(undefined);
    setFormOpen(true);
  }

  function openEdit(device: Device) {
    setEditing(device);
    setFormOpen(true);
  }

  async function saveDevice(body: DeviceInput) {
    if (!canManage) {
      throw new Error("Permission denied.");
    }

    if (editing) {
      await deviceApi.update(editing.id, body);
      notify("Device updated successfully.");
    } else {
      await deviceApi.create(body);
      notify("Device added successfully.");
    }

    await refresh();
  }

  async function deleteDevice() {
    if (!deleting || !canManage || deleteBusy) return;

    setDeleteBusy(true);
    setDeleteError("");

    try {
      await deviceApi.remove(deleting.id);
      setDeleting(null);
      notify("Device removed successfully.");
      await refresh();
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : "Unable to remove device."
      );
    } finally {
      setDeleteBusy(false);
    }
  }

  const filtered = devices.filter(device =>
    `${device.name} ${device.ip_address} ${device.device_type}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  const up = devices.filter(
    device => getStatus(device.id) === "UP"
  ).length;

  const down = devices.filter(
    device => getStatus(device.id) === "DOWN"
  ).length;

  // Display services of the selected device.
  if (selectedDevice) {
    return (
      <DeviceServices
        key={selectedDevice.id}
        device={selectedDevice}
        close={() => {
          setSelectedDevice(null);
          void refresh();
        }}
      />
    );
  }

  return (
    <div className="page-stack">
      <div className="stat-grid device-stat-grid">
<StatTile
  label="Stale devices"
  value={error ? "-" : devices.filter(
    device => getStatus(device.id) === "STALE"
  ).length}
  tone="paused"
/>
        <StatTile
          label="Total devices"
          value={error ? "-" : devices.length}
        />

        <StatTile
          label="Devices up"
          value={error ? "-" : up}
          tone="positive"
        />

        <StatTile
          label="Devices down"
          value={error ? "-" : down}
          tone="negative"
        />

        <StatTile
          label="Online collectors"
          value={error ? "-" : collectors.filter(
            c => c.status === "ONLINE"
          ).length}
        />
      </div>
{!loading && !error && (
  <CollectorStatus collectors={collectors} />
)}
      <Panel
        title="Device inventory"
        description="Registered devices and live monitoring status"
        action={
          <div className="form-actions">
<Status tone={
  connection === "live" ? "positive" :
  connection === "offline" ? "paused" :
  "neutral"
}>
  {connection === "live" ? "Live updates" :
   connection === "offline" ? "Polling fallback" :
   "Connecting"}
</Status>

            <Button onClick={() => void refresh(true)} disabled={loading}>
              Refresh
            </Button>

            {canManage && (
              <Button
                variant="primary"
                onClick={openAdd}
                disabled={loading || !!error}
              >
                <Plus size={16} />
                Add device
              </Button>
            )}
          </div>
        }
      >
        <div className="filters">
          <SearchFilter
            label="Search devices"
            placeholder="Search devices..."
            value={search}
            onChange={setSearch}
          />
        </div>

        {error && (
          <p className="error" role="alert">{error}</p>
        )}

        {loading ? (
          <Empty>Loading devices...</Empty>
        ) : error ? (
          <Empty>Device data is unavailable.</Empty>
        ) : filtered.length === 0 ? (
          <Empty>No devices found.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Device name</th>
                  <th>IP address</th>
                  <th>Type</th>
                  <th>Collector</th>
                  <th>Status</th>
                  <th>Services</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>

              <tbody>
                {filtered.map(device => {
                  const status = getStatus(device.id);

                  return (
                    <tr key={device.id}>
                      <td>
                        <button
                          className="table-link"
                          onClick={() => setSelectedDevice(device)}
                        >
                          <strong>{device.name}</strong>
                        </button>
                      </td>

                      <td>{device.ip_address}</td>
                      <td>{device.device_type}</td>
                      <td>{device.collector_id}</td>

                      <td>
                        <Status tone={
                          status === "UP" ? "positive" :
                          status === "DOWN" ? "negative" :
                          status === "STALE" ||
                          status === "UNREACHABLE" ? "paused" :
                          "neutral"
                        }>
                          {status}
                        </Status>
                      </td>

                      <td>
                        <button
                          className="table-link"
                          aria-label={`View services for ${device.name}`}
                          onClick={() => setSelectedDevice(device)}
                        >
                          View services
                        </button>
                      </td>

                      {canManage && (
                        <td className="row-actions">
			  <button
  className="table-link"
  aria-label={`Settings for ${device.name}`}
  title="Monitoring settings"
  onClick={() => setSettingsDevice(device)}
>
  <Settings size={16} />
</button>
                          <button
                            className="table-link"
                            aria-label={`Edit ${device.name}`}
                            title="Edit device"
                            onClick={() => openEdit(device)}
                          >
                            <Pencil size={16} />
                          </button>

                          <button
                            className="table-link"
                            aria-label={`Delete ${device.name}`}
                            title="Delete device"
                            onClick={() => {
                              setDeleteError("");
                              setDeleting(device);
                            }}
                          >
                            <Trash2 size={16} />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {settingsDevice && canManage && (
  <MonitoringSettingsForm
    device={settingsDevice}
    close={() => setSettingsDevice(null)}
    save={async (body) => {
      if (!canManage) {
        throw new Error("Permission denied.");
      }

      if (
        body.check_interval_seconds === null ||
        body.retry_interval_seconds === null ||
        body.max_check_attempts === null
      ) {
        throw new Error("All device settings are required.");
      }

      await deviceApi.updateSettings(settingsDevice.id, {
        check_interval_seconds: body.check_interval_seconds,
        retry_interval_seconds: body.retry_interval_seconds,
        max_check_attempts: body.max_check_attempts,
      });

      notify("Device monitoring settings saved.");
      await refresh();
    }}
  />
)}
      {formOpen && canManage && (
        <DeviceForm
          device={editing}
          collectors={collectors}
          close={() => setFormOpen(false)}
          save={saveDevice}
        />
      )}

      {deleting && canManage && (
        <Modal
          title="Delete device"
          close={() => {
            if (!deleteBusy) setDeleting(null);
          }}
        >
          <p>
            Are you sure you want to remove
            {" "}<strong>{deleting.name}</strong>?
          </p>

          <p className="muted" style={{ marginTop: 12 }}>
  {deleting.config_source === "PORTAL"
    ? "This removes the device and its managed monitoring services from Nagios during the next synchronization."
    : "This removes the device from the inventory only. Its external Nagios configuration will remain."}

  {" "}Devices with related monitoring history may
  not be removable.
</p>

          {deleteError && (
            <p className="error" role="alert">
              {deleteError}
            </p>
          )}

          <div className="dialog-actions">
            <Button
              onClick={() => setDeleting(null)}
              disabled={deleteBusy}
            >
              Cancel
            </Button>

            <Button
              variant="primary"
              onClick={deleteDevice}
              disabled={deleteBusy}
            >
              {deleteBusy ? "Deleting..." : "Delete device"}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}