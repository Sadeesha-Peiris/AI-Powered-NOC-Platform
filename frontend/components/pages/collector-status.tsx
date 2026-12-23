"use client";

import type { Collector } from "../../lib/devices";
import { Panel, Empty } from "../ui";

export function CollectorStatus({
  collectors,
}: {
  collectors: Collector[];
}) {
  return (
    <Panel
      title="Monitoring collectors"
      description="Collector availability and monitoring coverage"
    >
      {collectors.length === 0 ? (
        <Empty>No collectors registered.</Empty>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Collector</th>
                <th>Status</th>
                <th>Matched devices</th>
                <th>Matched services</th>
                <th>Last heartbeat</th>
              </tr>
            </thead>

            <tbody>
              {collectors.map(collector => (
                <tr key={collector.collector_id}>
                  <td>
                    <strong>{collector.collector_id}</strong>
                  </td>

                  <td>
                    <span
                      className={`status collector-${collector.status.toLowerCase()}`}
                    >
                      {collector.status}
                    </span>
                  </td>

                  <td>
                    {collector.matched_host_count}/
                    {collector.host_count}
                  </td>

                  <td>
                    {collector.matched_service_count}/
                    {collector.service_count}
                  </td>

                  <td>
                    {collector.heartbeat_age_seconds == null ? "Not yet connected" : `${collector.heartbeat_age_seconds} sec ago`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}