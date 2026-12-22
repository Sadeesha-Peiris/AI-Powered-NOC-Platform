\# Netdata Metrics API Integration



\## Overview



Integrates Netdata performance metrics into the existing

PostgreSQL device backend through Prometheus.



\## API



GET /api/devices/:id/metrics



Metrics are retrieved using the registered device name,

collector ID and tenant ID.



\## Supported Metrics



\- CPU utilization (%)

\- Memory utilization (%)

\- System uptime (seconds)

\- Disk read/write throughput (KiB/s)

\- Network receive/transmit throughput (kilobits/s)



\## Availability States



\- LIVE

\- PARTIAL

\- OFFLINE

\- UNAVAILABLE

\- NO\_DATA



Missing metrics are returned as null.

Simulated fallback values are not used by this endpoint.



\## Configuration



Set PROMETHEUS\_URL to the Prometheus server address.

The local default is http://127.0.0.1:9090.



Netdata targets require matching tenant\_id, collector\_id

and device labels.



\## Validation



\- 17 automated tests passed.

\- Live Ubuntu Netdata metrics retrieved successfully.

\- Device-specific API retrieval verified.

\- Missing Cisco telemetry correctly returned UNAVAILABLE.



\## Limitations



Production deployment requires real authentication

instead of temporary development authentication.



Physical Cisco Netdata retesting remains pending.



The earlier standalone metrics prototype is not used

by this integrated endpoint.

