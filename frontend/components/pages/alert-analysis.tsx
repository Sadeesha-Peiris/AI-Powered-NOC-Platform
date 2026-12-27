"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertChat } from "../alert-analysis/AlertChat";
import type { DemoAlert } from "../alert-analysis/types";
import { usePortal } from "../portal";
import styles from "./alert-analysis.module.css";

function alertType(alert: DemoAlert): DemoAlert["type"] {
  const description = `${alert.check} ${alert.title}`.toLowerCase();
  if (/\b(disk|filesystem|storage)\b/.test(description)) return "disk";
  if (/\b(interface|uplink|port)\b/.test(description)) return "interface";
  if (/\b(ping|host|unreachable)\b/.test(description)) return "host";
  if (alert.check) return "service";
  return "unknown";
}

export function AlertAnalysis() {
  const { ops } = usePortal();
  const router = useRouter();
  const searchParams = useSearchParams();
  const alerts: DemoAlert[] = ops.alerts.map((alert) => {
    const device = ops.devices.find((item) => item.id === alert.deviceId);
    const mapped: DemoAlert = {
      id: alert.id,
      type: "unknown",
      severity: alert.severity,
      status: alert.status,
      source: alert.source,
      title: alert.message,
      device: device?.hostname ?? alert.deviceId,
      ip: device?.ip ?? "Unknown",
      check: alert.service ?? "Host availability",
      observed: alert.observed ?? "Not reported",
      threshold: alert.threshold ?? "Not specified",
      triggeredAt: alert.triggeredAt,
      site: device?.site ?? "Unknown",
    };
    return { ...mapped, type: alertType(mapped) };
  });
  const selected = alerts.find((alert) => alert.id === searchParams.get("alertId")) ?? alerts[0];

  useEffect(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  }, []);

  if (!selected) {
    return <p className="muted">There are no alerts available to analyze.</p>;
  }

  return <div className={styles.chatPage}>
    <AlertChat
      alert={selected}
      alerts={alerts}
      onAlertChange={(id) => router.replace(`/alert-analysis?alertId=${encodeURIComponent(id)}`)}
    />
  </div>;
}
