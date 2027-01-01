# Innovera NOC portal

The web portal for the AI-Powered NOC Platform (see the SRS). It covers the portal frontend for Chathushi's and Supun's parts of the work, plus Supun's Prometheus and Grafana stack in [monitoring/](../monitoring/README.md).

Until the backend is ready, the portal runs on demo data stored in the browser. Every backend call goes through two modules ([lib/auth.ts](lib/auth.ts) and [lib/realtime.ts](lib/realtime.ts)), so switching to the real backend is a configuration change.

## Run locally

```sh
cd frontend
npm ci
npm run dev                                  # portal on http://localhost:3000
cd ../monitoring && docker compose up -d     # optional: live Grafana metrics
```

Sign in with one of the demo accounts listed on the login page. The password for all of them is `innovera-demo`.

| Account | Role | Lands on |
|---|---|---|
| `admin@innovera.online` | System Administrator | Operations overview |
| `perera@innovera.online` | Network Operations Engineer | Engineer dashboard |
| `lead@innovera.online` | Management Viewer | Executive dashboard |

Use the sun or moon button to switch themes. Changes to accounts, settings, alerts and incidents are kept in browser storage. To reset the demo data, clear the site's storage in the browser.

## Pages and roles

The permission matrix is in [lib/permissions.ts](lib/permissions.ts) and is shown on **Users and roles**. Navigation only lists the pages a role can open. Opening any other page by URL shows a "no access" message instead of the content.

| Page | Admin | Engineer | Viewer | What it does |
|---|---|---|---|---|
| Dashboard | ✓ | ✓ | ✓ | A different dashboard per role (FR-25, FR-26) |
| Network monitoring | ✓ | ✓ | ✓ | Grafana panels: network, single device, servers, historical trends |
| Alerts | ✓ | ✓ | | Filter by severity, device and status; acknowledge (records who and when) |
| Incidents | ✓ | ✓ | | Create from alerts, assign, change status, add notes; timeline of every change |
| Uptime and SLA | ✓ | ✓ | ✓ | Availability per device against its target |
| Reports | ✓ | | ✓ | Availability, incident and alert reports; CSV download and print or save as PDF |
| Users and roles, tenant settings, notifications | ✓ | | | Administration |

Device states use the Nagios vocabulary (host UP, DOWN, UNREACHABLE; service OK, WARNING, CRITICAL, UNKNOWN), and every colored state also has a text label.

## Connecting the backend

Set these in `.env.local`:

| Variable | Effect |
|---|---|
| `NEXT_PUBLIC_API_URL` | Turns off demo sign-in and uses the auth API below |
| `NEXT_PUBLIC_SOCKET_URL` | Connects to the Socket.IO server instead of the demo live feed |
| `GRAFANA_INTERNAL_URL` | Where the portal proxies `/grafana` to (default `http://localhost:3001`) |

The auth API the client expects ([lib/auth.ts](lib/auth.ts)):

| Request | Response |
|---|---|
| `POST /api/auth/login` `{ email, password }` | `{ accessToken, expiresIn, user }`, and sets the refresh token as an httpOnly cookie |
| `POST /api/auth/refresh` (cookie) | `{ accessToken, expiresIn, user }` |
| `POST /api/auth/logout` (cookie) | 204 |

`user` is `{ id, name, email, role, tenantId }`, where `role` is `admin`, `engineer` or `viewer`.

The backend ([backend/devices/portal-auth.js](../backend/devices/portal-auth.js)) issues `accessToken` as a JWT signed with HS256, valid for 5 minutes. Its claims are `sub` (user id), `tid` (tenant), `role`, `name`, `email` and `jti`, with issuer `innovera-noc` and audience `innovera-portal`. The refresh token stays a random value in the httpOnly cookie and changes on every refresh. The signing key is the backend's `JWT_SECRET` environment variable, at least 32 characters, and the backend does not start without it. The portal treats the token as an opaque string.

How the client handles tokens:
- It renews the access token 30 seconds before it expires, and when the tab regains focus.
- `authFetch()` adds the bearer token to every API call and retries once after a 401.
- Concurrent callers share a single refresh request.

The Socket.IO client sends the access token in `auth.token` and listens for `alert.new`, `device.status_changed` and `analysis.ready`. Alerts with an id the portal already has are ignored.

Hiding pages in the portal is not security. The backend must enforce the same permission matrix and tenant isolation on every request (FR-02, FR-04).

Pages still on demo data until their APIs exist:
- Alerts, incidents and device states (`lib/ops.ts`).
- SLA figures.
- The notification log.

## Code layout

| Path | Contents |
|---|---|
| [components/workspace.tsx](components/workspace.tsx) | Shell: session, token refresh, route guards, navigation, live feed |
| [components/portal.tsx](components/portal.tsx) | Shared context: the signed-in user, permissions, data and actions |
| [components/ui.tsx](components/ui.tsx) | Shared components: buttons, panels, dialogs, filters, status labels, stat tiles |
| [components/charts.tsx](components/charts.tsx) | Incident trend and SLA charts |
| `components/pages/` | One file per page group |
| [lib/](lib/) | Auth, permissions, real-time, demo data, Grafana panel config |
| [e2e/](e2e/portal.spec.ts) | End-to-end UI tests |
| [../monitoring/](../monitoring/README.md) | Prometheus, Grafana, exporters and simulated devices |

## Tests

```sh
npm run typecheck
npm run build
npm run test:e2e    # Playwright, uses installed Google Chrome; reuses a running `npm run dev`
```

The end-to-end tests cover the acceptance checks in SRS section 8:
- Role-based login and blocked pages.
- Invalid and disabled accounts.
- Sign-out.
- Alert filtering and acknowledgement.
- Creating, assigning and resolving an incident.
- CSV report download.
- SLA text labels.
- Token refresh.
- The real-time alert feed.
