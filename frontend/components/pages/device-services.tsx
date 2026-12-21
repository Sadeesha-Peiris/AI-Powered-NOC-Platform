"use client";

import {
  connectMonitoringRealtime,
  type MonitoringConnection,
} from "../../lib/monitoring-realtime";
import { useCallback, useEffect, useState } from "react";
import {
  Plus, Pencil, Trash2, ArrowLeft, Settings
} from "lucide-react";
import {
  deviceApi,
  type Device,
  type Service,
  type ServiceInput,
  type LiveStatus,
} from "../../lib/devices";

import {
  Button,
  Panel,
  Status,
  Empty,
  Modal,
} from "../ui";

import { usePortal } from "../portal";
import { ServiceForm } from "./service-form";
import { MonitoringSettingsForm } from "./monitoring-settings";

export function DeviceServices({
  device,
  close,
}: {
  device: Device;
  close: () => void;
}) {
  const { can, notify } = usePortal();
  const canManage = can("devices.manage");
const [connection, setConnection] =
  useState<MonitoringConnection>("connecting");

  const [settingsService, setSettingsService] =
  useState<Service | null>(null);

  const [services, setServices] = useState<Service[]>([]);
  const [live, setLive] = useState<LiveStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Service>();
  const [deleting, setDeleting] = useState<Service | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const refresh = useCallback(async (silent = false) => {
  if (!silent) {
    setLoading(true);
    setError("");
  }

    try {
      const [serviceList, liveList] = await Promise.all([
        deviceApi.services(device.id),
        deviceApi.liveServices(device.id),
      ]);

      setServices(serviceList);
      setLive(liveList);
setError("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load services."
      );
    } finally {
  if (!silent) {
    setLoading(false);
  }
}
  }, [device.id]);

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

  async function saveService(body: ServiceInput) {
    if (!canManage) {
      throw new Error("Permission denied.");
    }

    if (editing) {
      await deviceApi.updateService(
        device.id,
        editing.id,
        body
      );

      notify("Service updated successfully.");
    } else {
      await deviceApi.createService(device.id, body);
      notify("Service added successfully.");
    }

    await refresh();
  }

  async function deleteService() {
    if (!deleting || !canManage || deleteBusy) return;

    setDeleteBusy(true);
    setDeleteError("");

    try {
      await deviceApi.removeService(
        device.id,
        deleting.id
      );

      setDeleting(null);
      notify("Service removed successfully.");
      await refresh();
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : "Unable to remove service."
      );
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="page-stack">
      <div className="form-actions">
        <Button onClick={close}>
          <ArrowLeft size={16} />
          Back to devices
        </Button>
      </div>

      <Panel
        title={device.name}
        description={
          `${device.ip_address} | ${device.device_type} | ${device.collector_id}`
        }
      >
        <p className="muted">
          Registered monitoring services: {
            loading || error ? "-" : services.length
          }
        </p>
      </Panel>

      <Panel
        title="Monitoring services"
        description="Registered services and live check results"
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
                disabled={loading || !!error}
                onClick={() => {
                  setEditing(undefined);
                  setFormOpen(true);
                }}
              >
                <Plus size={16} />
                Add service
              </Button>
            )}
          </div>
        }
      >
        {error && (
          <p className="error" role="alert">{error}</p>
        )}

        {loading ? (
          <Empty>Loading services...</Empty>
        ) : error ? (
          <Empty>Service data is unavailable.</Empty>
        ) : services.length === 0 ? (
          <Empty>No registered services.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Service name</th>
                  <th>Check type</th>
                  <th>Port</th>
                  <th>Status</th>
                  <th>Plugin output</th>
                  {canManage && <th>Actions</th>}
                </tr>
              </thead>

              <tbody>
                {services.map(service => {
                  const status = getStatus(service.id);

                  const current = live.find(
                    item => item.id === service.id
                  );

                  return (
                    <tr key={service.id}>
                      <td><strong>{service.name}</strong></td>
                      <td>{service.check_type}</td>
                      <td>{service.port ?? "-"}</td>

                      <td>
                        <Status tone={
                          status === "OK" ? "positive" :
                          status === "CRITICAL" ? "negative" :
                          status === "WARNING" ||
                          status === "STALE" ? "paused" :
                          "neutral"
                        }>
                          {status}
                        </Status>
                      </td>

                      <td>
                        {current?.plugin_output ?? "-"}
                        {status === "STALE" && (
                          <small>Last known result</small>
                        )}
                      </td>

                      {canManage && (
                        <td className="row-actions">
                          <button
  className="table-link"
  aria-label={`Settings for ${service.name}`}
  title="Monitoring settings"
  onClick={() => setSettingsService(service)}
>
  <Settings size={16} />
</button>
                          <button
                            className="table-link"
                            aria-label={`Edit ${service.name}`}
                            title="Edit service"
                            onClick={() => {
                              setEditing(service);
                              setFormOpen(true);
                            }}
                          >
                            <Pencil size={16} />
                          </button>

                          <button
                            className="table-link"
                            aria-label={`Delete ${service.name}`}
                            title="Delete service"
                            onClick={() => {
                              setDeleteError("");
                              setDeleting(service);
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

{settingsService && canManage && (
  <MonitoringSettingsForm
    device={device}
    service={settingsService}
    close={() => setSettingsService(null)}
    save={async (body) => {
      if (!canManage) {
        throw new Error("Permission denied.");
      }

      await deviceApi.updateServiceSettings(
        device.id,
        settingsService.id,
        body
      );

      notify("Service monitoring settings saved.");
      await refresh();
    }}
  />
)}

{formOpen && canManage && (
        <ServiceForm
          service={editing}
          close={() => setFormOpen(false)}
          save={saveService}
	  managed={device.config_source === "PORTAL"}
        />
      )}

      {deleting && canManage && (
        <Modal
          title="Delete service"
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
    ? "This removes the service from the inventory and its Nagios configuration during the next synchronization."
    : "This removes the service from the inventory only. Its external Nagios configuration will remain."}

  {" "}Services with related monitoring history may
  not be removable.
</p>

          {deleteError && (
            <p className="error" role="alert">
              {deleteError}
            </p>
          )}

          <div className="dialog-actions">
            <Button
              disabled={deleteBusy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </Button>

            <Button
              variant="primary"
              disabled={deleteBusy}
              onClick={deleteService}
            >
              {deleteBusy ? "Deleting..." : "Delete service"}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}