"use client";

import { useState, type FormEvent } from "react";
import {
  deviceTypes,
  type Device,
  type DeviceInput,
  type DeviceType,
  type Collector,
} from "../../lib/devices";
import { Button, Modal } from "../ui";

export function DeviceForm({
  device,
  collectors,
  close,
  save,
}: {
  device?: Device;
  collectors: Collector[];
  close: () => void;
  save: (body: DeviceInput) => Promise<void>;
}) {
  const managed = !device || device.config_source === "PORTAL";

  const [name, setName] = useState(device?.name ?? "");
  const [ip, setIp] = useState(device?.ip_address ?? "");

  const [type, setType] = useState<DeviceType>(
    device?.device_type ?? "OTHER"
  );

  const [collector, setCollector] = useState(
    device?.collector_id ?? collectors[0]?.collector_id ?? ""
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const collectorIds = Array.from(new Set([
    ...collectors.map(c => c.collector_id),
    ...(device ? [device.collector_id] : []),
  ]));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;

    setError("");

    if (managed) {
      if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(name.trim())) {
        setError(
          "Use letters, numbers, dots, underscores and hyphens."
        );
        return;
      }

      const parts = ip.trim().split(".");

      if (
        parts.length !== 4 ||
        !parts.every(part =>
          /^(0|[1-9]\d{0,2})$/.test(part) &&
          Number(part) <= 255
        )
      ) {
        setError("Enter a valid IPv4 address.");
        return;
      }
    }

    setBusy(true);

    try {
      await save({
        name: name.trim(),
        ip_address: ip.trim(),
        device_type: type,
        collector_id: collector,
      });

      close();

    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save device."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={device ? "Edit device" : "Add device"}
      close={() => { if (!busy) close(); }}
    >
      <form className="edit-form" onSubmit={submit}>

        <label>
          Device name
          <input
            required
            maxLength={managed ? 128 : 255}
            value={name}
            onChange={e => setName(e.target.value)}
          />
        </label>

        <label>
          IP address
          <input
            required
            value={ip}
            placeholder="192.168.1.100"
            onChange={e => setIp(e.target.value)}
          />
        </label>

        <label>
          Device type
          <select
            value={type}
            onChange={e => setType(e.target.value as DeviceType)}
          >
            {deviceTypes.map(item => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>

        <label>
          Collector
          <select
            required
            value={collector}
            onChange={e => setCollector(e.target.value)}
          >
            <option value="">Select collector</option>

            {collectorIds.map(id => (
              <option key={id}>{id}</option>
            ))}
          </select>
        </label>

        <p className="muted">
          {managed
            ? "Monitoring changes will be applied during the next collector synchronization."
            : "This device is configured externally. Inventory changes do not modify its Nagios definitions."}
        </p>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}

        <div className="dialog-actions">

          <Button onClick={close} disabled={busy}>
            Cancel
          </Button>

          <Button
            type="submit"
            variant="primary"
            disabled={
              busy || !name.trim() || !ip.trim() || !collector
            }
          >
            {busy
              ? "Saving..."
              : device
                ? "Save changes"
                : "Add device"}
          </Button>

        </div>
      </form>
    </Modal>
  );
}