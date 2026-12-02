"use client";

import { useState } from "react";
import { duration, percent } from "../../lib/format";
import { downtimeMinutes, slaMet, slaPeriods, slaRecords, type SlaPeriod, type SlaRecord } from "../../lib/ops";
import { SlaChart } from "../charts";
import { usePortal } from "../portal";
import { Panel, Select, StatTile, Status } from "../ui";

export function slaSummary(records: SlaRecord[]) {
  const met = records.filter(slaMet).length;
  const average = records.reduce((sum, item) => sum + item.uptimePercent, 0) / Math.max(1, records.length);
  const downtime = records.reduce((sum, item) => sum + downtimeMinutes(item), 0);
  return { met, average, downtime, total: records.length };
}

export function Sla() {
  const { ops, device } = usePortal();
  const [period, setPeriod] = useState<SlaPeriod>("This month");
  const records = slaRecords(ops.devices, period);
  const summary = slaSummary(records);
  const hostname = (id: string) => device(id)?.hostname ?? id;
  const missed = records.filter((item) => !slaMet(item));

  return <div className="page-stack">
    <div className="filters"><Select label="Period" value={period} options={slaPeriods} onChange={(value) => setPeriod(value as SlaPeriod)} /></div>
    <div className="stat-grid">
      <StatTile label="Average availability" value={percent(summary.average)} detail={period} />
      <StatTile label="SLA targets met" value={`${summary.met} of ${summary.total}`} tone={summary.met === summary.total ? "positive" : "negative"}
        detail={missed.length ? `Missed: ${missed.map((item) => hostname(item.deviceId)).join(", ")}` : "All devices on target"} />
      <StatTile label="Total downtime" value={duration(summary.downtime)} detail="Across all devices" />
      <StatTile label="Lowest availability" value={percent(Math.min(...records.map((item) => item.uptimePercent)))}
        detail={hostname([...records].sort((a, b) => a.uptimePercent - b.uptimePercent)[0]?.deviceId ?? "")} />
    </div>
    <Panel title="Uptime against target" description={`${period} · measured by availability checks`}>
      <SlaChart records={records} hostname={hostname} />
    </Panel>
    <Panel title="SLA by device" description="Targets: 99.9% network devices, 99.5% servers, 99.0% access points">
      <SlaTable records={records} />
    </Panel>
  </div>;
}

export function SlaTable({ records }: { records: SlaRecord[] }) {
  const { device } = usePortal();
  return <div className="table-wrap numeric-table"><table>
    <thead><tr><th>Device</th><th>Type</th><th>Uptime</th><th>Target</th><th>Downtime</th><th>SLA</th></tr></thead>
    <tbody>{records.map((record) => {
      const host = device(record.deviceId);
      const met = slaMet(record);
      return <tr key={record.deviceId}>
        <td><strong>{host?.hostname}</strong><small>{host?.site}</small></td>
        <td>{host?.type}</td>
        <td>{percent(record.uptimePercent)}</td>
        <td>{percent(record.targetPercent, 1)}</td>
        <td>{duration(downtimeMinutes(record))}</td>
        <td><Status tone={met ? "positive" : "negative"}>{met ? "Met" : "Missed"}</Status></td>
      </tr>;
    })}</tbody>
  </table></div>;
}
