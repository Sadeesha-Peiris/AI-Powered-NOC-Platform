"use client";

import { useState, type FormEvent } from "react";
import {
  checkTypes,
  type CheckType,
  type Service,
  type ServiceInput,
} from "../../lib/devices";
import { Button, Modal } from "../ui";

export function ServiceForm({
  service,
  close,
  save,
}: {
  service?: Service;
  close: () => void;
  save: (body: ServiceInput) => Promise<void>;
}) {
  const [name, setName] = useState(service?.name ?? "");
  const [type, setType] = useState<CheckType>(
    service?.check_type ?? "ICMP"
  );
  const [port, setPort] = useState(
    service?.port?.toString() ?? ""
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function changeType(next: CheckType) {
    setType(next);

    const defaults: Partial<Record<CheckType, string>> = {
      SNMP: "161",
      SSH: "22",
      HTTP: "80",
      HTTPS: "443",
    };

    setPort(defaults[next] ?? "");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;

    const portValue = port.trim() ? Number(port) : null;

    if (
      portValue !== null &&
      (!Number.isInteger(portValue) ||
        portValue < 1 ||
        portValue > 65535)
    ) {
      setError("Enter a valid port between 1 and 65535.");
      return;
    }

    setBusy(true);
    setError("");

    try {
      await save({
        name: name.trim(),
        check_type: type,
        port: portValue,
      });

      close();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save service."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={service ? "Edit service" : "Add service"}
      close={() => {
        if (!busy) close();
      }}
    >
      <form className="edit-form" onSubmit={submit}>
        <label>
          Service name
          <input
            required
            maxLength={255}
            value={name}
            placeholder="ICMP Ping"
            onChange={e => setName(e.target.value)}
          />
        </label>

        <label>
          Check type
          <select
            value={type}
            onChange={e =>
              changeType(e.target.value as CheckType)
            }
          >
            {checkTypes.map(item => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>

        {type !== "ICMP" && (
          <label>
            Port
            <input
              type="number"
              min={1}
              max={65535}
              step={1}
              required={type === "TCP"}
              value={port}
              placeholder="Optional"
              onChange={e => setPort(e.target.value)}
            />
          </label>
        )}

        <p className="muted">
          Registering a service does not automatically
          create its Nagios monitoring configuration.
        </p>

        {error && (
          <p className="error" role="alert">{error}</p>
        )}

        <div className="dialog-actions">
          <Button onClick={close} disabled={busy}>
            Cancel
          </Button>

          <Button
            type="submit"
            variant="primary"
            disabled={busy || !name.trim()}
          >
            {busy
              ? "Saving..."
              : service
              ? "Save changes"
              : "Add service"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}