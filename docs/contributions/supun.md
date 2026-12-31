# Supun - Contribution Record

## Assigned Module

Backend core, security, Prometheus, Grafana and Docker

## Completed Work

| Task ID | Task | Status |
|---|---|---|
| SU-01 | Prometheus setup: SNMP, ICMP and node_exporter scrape jobs, recording rules, configurable retention | Completed |
| SU-02 | Grafana setup: Prometheus data source, dashboards as code (network, device, servers, historical trends) | Completed |
| SU-03 | Grafana alert rules: device unreachable, high latency, interface errors | Completed |
| SU-04 | Grafana accounts mirroring the three roles, embedding through the portal at `/grafana` | Completed |
| SU-05 | Docker Compose for the monitoring stack, with simulated SNMP devices for testing | Completed |
| SU-06 | Portal login page and client-side access-token refresh | Completed (demo mode; backend auth API pending) |
| SU-07 | User and role management pages, permission matrix, tenant settings | Completed (demo mode) |
| SU-08 | JWT access tokens for portal sign-in (HS256, `JWT_SECRET`), with refresh-token rotation and immediate revocation on sign-out | Completed |

The same pull request also contains the portal shell, role dashboards, alerts, incidents, SLA and reports pages from Chathushi's module, because the portal is a single app. See the pull request description.

## Test Results

| Test | Result |
|---|---|
| All Prometheus targets up; unreachable demo device reported down | Pass |
| All 57 Grafana panel queries return data | Pass |
| Grafana roles: Admin, Editor, Viewer accounts | Pass |
| Portal end-to-end tests (12 Playwright tests, SRS section 8 checks) | Pass |
| Portal type check and production build | Pass |
| Portal sign-in JWT tests (`npm run test:auth` in `backend/devices`): forged, tampered, unsigned and expired tokens rejected; refresh rotation; sign-out and disabled accounts revoke access | Pass |

## Remaining Work

- Database schema and migrations
- Require the JWT on the device, live-status, settings and collector-health APIs, which still use a temporary development user, plus RBAC middleware and tenant isolation
- Users, roles and tenants APIs
- Socket.IO server with JWT authentication
- Nagios-to-Prometheus integration (with Sadeesha) and Netdata-to-Prometheus integration (with Kaveena)
- Replace anonymous Grafana viewing with authenticated or signed embedding
- HTTPS, alert ingest API key and secret handling
