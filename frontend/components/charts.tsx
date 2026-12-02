"use client";

import { useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import { dateFormat, duration, percent } from "../lib/format";
import { downtimeMinutes, slaMet, type SlaRecord, type WeeklyIncidents } from "../lib/ops";

type Tip = { x: number; y: number; content: ReactNode } | null;

/** One tooltip per chart, positioned inside the chart box; shown on hover and keyboard focus. */
function useTooltip() {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip>(null);
  function place(target: Element, content: ReactNode, clientX?: number) {
    const outer = box.current?.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    if (!outer) return;
    setTip({ x: (clientX ?? rect.left + rect.width / 2) - outer.left, y: rect.top - outer.top, content });
  }
  const handlers = (content: ReactNode) => ({
    onPointerMove: (event: PointerEvent<HTMLElement>) => place(event.currentTarget, content, event.clientX),
    onPointerLeave: () => setTip(null),
    onFocus: (event: FocusEvent<HTMLElement>) => place(event.currentTarget, content),
    onBlur: () => setTip(null),
  });
  const node = tip && <div className="chart-tip" role="presentation" style={{ left: tip.x, top: tip.y }}>{tip.content}</div>;
  return { box, handlers, node };
}

const severityKeys = ["Critical", "Major", "Minor"] as const;

function niceMax(value: number) {
  const step = value <= 5 ? 1 : value <= 10 ? 2 : 5;
  return Math.max(step, Math.ceil(value / step) * step);
}

/** Stacked weekly incident counts by severity. */
export function IncidentTrendChart({ rows, timezone }: { rows: WeeklyIncidents[]; timezone: string }) {
  const { box, handlers, node } = useTooltip();
  const format = dateFormat(timezone);
  const total = (row: WeeklyIncidents) => row.Critical + row.Major + row.Minor;
  const max = niceMax(Math.max(...rows.map(total)));
  const ticks = Array.from({ length: max + 1 }, (_, index) => index).filter((value) => value % (max <= 5 ? 1 : max <= 10 ? 2 : 5) === 0);

  return <figure className="chart">
    <div className="chart-legend" aria-hidden="true">{severityKeys.map((key) => <span key={key}><i className={`key bar ${key.toLowerCase()}`} />{key}</span>)}</div>
    <div className="bar-chart" ref={box}>
      <div className="y-axis" aria-hidden="true">{ticks.map((tick) => <span key={tick} style={{ bottom: `${(tick / max) * 100}%` }}>{tick}</span>)}</div>
      <div className="plot">
        {ticks.map((tick) => <span key={tick} className="gridline" style={{ bottom: `${(tick / max) * 100}%` }} aria-hidden="true" />)}
        {rows.map((row, index) => {
          const label = `Week of ${format.format(new Date(row.weekStart))}${index === rows.length - 1 ? " (this week)" : ""}`;
          const summary = `${label}: ${total(row)} incidents, ${row.Critical} critical, ${row.Major} major, ${row.Minor} minor`;
          return <div key={row.weekStart} className="bar-slot" tabIndex={0} aria-label={summary} {...handlers(<>
            <strong>{total(row)} incidents</strong><span>{label}</span>
            {severityKeys.map((key) => <span key={key} className="tip-row"><i className={`key line ${key.toLowerCase()}`} />{row[key]} {key.toLowerCase()}</span>)}
          </>)}>
            <div className="bar-stack" style={{ height: `${(total(row) / max) * 100}%` }}>
              {severityKeys.filter((key) => row[key] > 0).map((key) => <span key={key} className={`segment ${key.toLowerCase()}`} style={{ flexGrow: row[key] }} />)}
            </div>
          </div>;
        })}
      </div>
      <div className="x-axis" aria-hidden="true">{rows.map((row, index) => <span key={row.weekStart}>{index === rows.length - 1 ? "This week" : format.format(new Date(row.weekStart))}</span>)}</div>
      {node}
    </div>
    <figcaption className="sr-only">Incidents per week by severity for the last {rows.length} weeks.</figcaption>
  </figure>;
}

/** Uptime per device as a dot on a percentage scale, with the device's SLA target as a tick. */
export function SlaChart({ records, hostname }: { records: SlaRecord[]; hostname: (deviceId: string) => string }) {
  const { box, handlers, node } = useTooltip();
  const sorted = [...records].sort((a, b) => a.uptimePercent - b.uptimePercent);
  const low = Math.min(...records.flatMap((item) => [item.uptimePercent, item.targetPercent]));
  const min = Math.min(99, Math.floor((low - 0.1) * 2) / 2);
  const position = (value: number) => `${((value - min) / (100 - min)) * 100}%`;
  const ticks = Array.from({ length: Math.round((100 - min) / 0.5) + 1 }, (_, index) => min + index * 0.5);

  return <figure className="chart">
    <div className="chart-legend" aria-hidden="true">
      <span><i className="key circle met" />Target met</span>
      <span><i className="key circle breached" />Target missed</span>
      <span><i className="key tick" />SLA target</span>
    </div>
    <div className="dot-chart" ref={box}>
      {sorted.map((record) => {
        const met = slaMet(record);
        const name = hostname(record.deviceId);
        return <div key={record.deviceId} className="dot-row" tabIndex={0}
          aria-label={`${name}: ${percent(record.uptimePercent)} uptime, target ${percent(record.targetPercent, 1)}, ${met ? "met" : "missed"}`}
          {...handlers(<>
            <strong>{percent(record.uptimePercent)}</strong><span>{name}</span>
            <span>Target {percent(record.targetPercent, 1)} · {met ? "met" : "missed"}</span>
            <span>Downtime {duration(downtimeMinutes(record))}</span>
          </>)}>
          <span className="dot-label">{name}</span>
          <span className="dot-track">
            <span className="target-tick" style={{ left: position(record.targetPercent) }} />
            <span className={`dot ${met ? "met" : "breached"}`} style={{ left: position(record.uptimePercent) }} />
          </span>
          <span className="dot-value">{percent(record.uptimePercent)}</span>
        </div>;
      })}
      <div className="dot-row axis" aria-hidden="true">
        <span />
        <span className="dot-track">{ticks.map((tick) => <span key={tick} className="axis-tick" style={{ left: position(tick) }}>{tick.toFixed(1)}%</span>)}</span>
        <span />
      </div>
      {node}
    </div>
    <figcaption className="sr-only">Uptime per device compared with its SLA target.</figcaption>
  </figure>;
}
