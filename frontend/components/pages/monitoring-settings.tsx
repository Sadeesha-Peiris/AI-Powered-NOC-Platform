"use client";

import { useState, type FormEvent } from "react";
import {
  type Device,
  type Service,
  type MonitoringSettings,
  type ServiceSettings,
} from "../../lib/devices";
import { Button, Modal } from "../ui";
import { demoMode } from "../../lib/auth";
import { PerformanceSettingsForm } from "./performance-settings";

const fields = [
  {
    key: "check_interval_seconds",
    label: "Check interval (seconds)",
    min: 10,
    max: 86400,
    description: "Time between normal monitoring checks.",
  },
  {
    key: "retry_interval_seconds",
    label: "Retry interval (seconds)",
    min: 10,
    max: 3600,
    description: "Time between checks after a failure.",
  },
  {
    key: "max_check_attempts",
    label: "Maximum check attempts",
    min: 1,
    max: 20,
    description: "Failed check attempts before a HARD state.",
  },
] as const;

export function MonitoringSettingsForm({
  device,
  service,
  close,
  save,
}: {
  device: Device;
  service?: Service;
  close: () => void;
  save: (body: ServiceSettings) => Promise<void>;
}) {
  const initial = service ?? device;

  const [values, setValues] = useState<
    Record<keyof MonitoringSettings, string>
  >({
    check_interval_seconds:
      initial.check_interval_seconds?.toString() ?? "",
    retry_interval_seconds:
      initial.retry_interval_seconds?.toString() ?? "",
    max_check_attempts:
      initial.max_check_attempts?.toString() ?? "",
  });

  const [showPerformance, setShowPerformance] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;

    setError("");

    const body: ServiceSettings = {
      check_interval_seconds: null,
      retry_interval_seconds: null,
      max_check_attempts: null,
    };

    for (const field of fields) {
      const raw = values[field.key].trim();

      if (service && raw === "") {
        body[field.key] = null;
        continue;
      }

      const value = Number(raw);

      if (
        raw === "" ||
        !Number.isInteger(value) ||
        value < field.min ||
        value > field.max
      ) {
        setError(
          `${field.label} must be between ${field.min} and ${field.max}.`
        );
        return;
      }

      body[field.key] = value;
    }

    setBusy(true);

    try {
      await save(body);
      close();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save monitoring settings."
      );
    } finally {
      setBusy(false);
    }
  }

  if (!service && showPerformance) {
    return (
      <PerformanceSettingsForm
        device={device}
        back={() => setShowPerformance(false)}
        close={close}
      />
    );
  }

  return (
    <Modal
      title="Monitoring settings"
      close={() => {
        if (!busy) close();
      }}
    >
      <form className="edit-form" onSubmit={submit}>
        <p>
          <strong>{device.name}</strong>
          {service && ` / ${service.name}`}
        </p>

        {!service && !demoMode && (
          <button type="button" className="button secondary"
            disabled={busy}
            onClick={() => setShowPerformance(true)}>
            Performance sources
          </button>
        )}

        {fields.map(field => (
          <label key={field.key}>
            {field.label}

            <input
              type="number"
              min={field.min}
              max={field.max}
              step={1}
              required={!service}
              disabled={busy}
              value={values[field.key]}
              placeholder={
                service
                  ? `Inherit: ${device[field.key]}`
                  : undefined
              }
              onChange={event =>
                setValues(current => ({
                  ...current,
                  [field.key]: event.target.value,
                }))
              }
            />

            <small className="muted">
              {field.description}
            </small>

            {service && (
              <small className="muted">
                Effective value: {
                  values[field.key] ||
                  device[field.key]
                }
              </small>
            )}
          </label>
        ))}

        {service && (
          <>
            <p className="muted">
              Leave a field empty to inherit the
              corresponding device setting.
            </p>

            <Button
              disabled={busy}
              onClick={() =>
                setValues({
                  check_interval_seconds: "",
                  retry_interval_seconds: "",
                  max_check_attempts: "",
                })
              }
            >
              Inherit all device settings
            </Button>
          </>
        )}

        <p className="muted">
          Saved settings are applied to matching Nagios
          definitions through collector synchronization.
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
            disabled={busy}
          >
            {busy ? "Saving..." : "Save settings"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}