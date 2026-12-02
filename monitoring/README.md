# Innovera NOC monitoring stack

> This README covers the Prometheus and Grafana stack (`docker-compose.yml`, `prometheus/`, `grafana/`, `blackbox/`, `simulator/`). The Nagios event handlers, device profiles and simulation scripts in `config/`, `handlers/`, `simulation/` and `tests/` are the Nagios module.

Grafana, Prometheus and exporters that monitor network devices over SNMP and ping. The NOC app shows the Grafana panels on its **Network monitoring** page.

```
simulated devices (SNMP) ─┐
real devices             ─┼─> snmp_exporter ─────┐
ping targets ─> blackbox_exporter ───────────────┤
servers ─> node_exporter ────────────────────────┼─> Prometheus ─> Grafana ─> NOC app /monitoring
```

## Start and stop

You need Docker. On macOS without Docker Desktop, use Colima: `brew install colima docker docker-compose`, then `colima start`.

```sh
cd monitoring
docker compose up -d --build   # start (first run builds the device simulator)
docker compose ps              # check that every service is running
docker compose down            # stop (keeps the stored metrics)
docker compose down -v         # stop and delete all stored metrics and Grafana data
```

Then run the NOC portal (`npm run dev` in `frontend/`) and open <http://localhost:3000/monitoring>.

| Service | Address |
|---|---|
| Grafana through the NOC app | <http://localhost:3000/grafana/> |
| Grafana directly | <http://localhost:3001/grafana/> |
| Prometheus | <http://localhost:9090> |

## Grafana accounts

Created automatically by the `grafana-users` service ([setup-users.sh](setup-users.sh)). They mirror the NOC app roles. Demo password for all: `innovera-demo`.

| Account | NOC role | Grafana role | Can do |
|---|---|---|---|
| `admin@innovera.online` | System Administrator | Admin | Everything, including users and data sources |
| `perera@innovera.online` | Network Operations Engineer | Editor | Edit dashboards and alert rules |
| `lead@innovera.online` | Management Viewer | Viewer | View only |

The built-in `admin` account also uses `innovera-demo`. To change passwords, create `monitoring/.env` with `GRAFANA_ADMIN_PASSWORD=...` and `TEAM_PASSWORD=...` before the first start.

Visitors who are not signed in can view dashboards read-only. The NOC app needs this to embed the panels. That is fine for a local demo, but a real deployment must replace it with single sign-on.

## Monitored devices

| Device | Type | How it is monitored |
|---|---|---|
| CORE-ROUTER-01 | Simulated router, 4 interfaces | SNMP and ping |
| DIST-SWITCH-01 | Simulated switch, 6 interfaces | SNMP and ping |
| ACCESS-SWITCH-02 | Simulated switch, 8 interfaces, one with errors | SNMP and ping |
| EDGE-SWITCH-03 | Deliberately unreachable (10.20.3.1), matches alert ALT-0042 in the app | SNMP and ping, both fail |
| INTERNET-UPLINK | 1.1.1.1 | Ping only |
| NOC-SERVER-01 | The Docker host (the Colima VM on a Mac), standing in for a monitored Ubuntu server | node_exporter and ping |

The simulated devices are [snmpsim](https://github.com/lextudio/snmpsim) containers. Their interface data comes from [simulator/generate.py](simulator/generate.py). Edit that file and run `python3 simulator/generate.py` to change interfaces or traffic levels, then restart the simulator containers with `docker compose restart core-router-01 dist-switch-01 access-switch-02`.

### Add a real server

Install [node_exporter](https://github.com/prometheus/node_exporter) on the server (port 9100), allow this machine to reach it, and add it to [prometheus/targets/servers.yml](prometheus/targets/servers.yml) and [prometheus/targets/ping.yml](prometheus/targets/ping.yml). It then appears in the System overview dashboard.

The demo server's node_exporter runs with the host's network and process namespace and reads the host filesystem read-only. It skips folders shared from the Mac (such as `/Users`), so nothing from your home folder is collected. Its port is not published on the Mac.

### Add a real device

1. Enable SNMP v2c on the device with read-only community `public`, and allow this machine to query it.
2. Add it to [prometheus/targets/snmp-devices.yml](prometheus/targets/snmp-devices.yml) and [prometheus/targets/ping.yml](prometheus/targets/ping.yml). Each file has an example in its comments.
3. Wait about 30 seconds. Prometheus reloads these files automatically and the device appears in the dashboard's device list.

If the device uses a community other than `public`, add an auth entry to a custom `snmp.yml` for snmp_exporter. See the [snmp_exporter documentation](https://github.com/prometheus/snmp_exporter).

## Dashboards

All dashboards are code: [grafana/build_dashboard.py](grafana/build_dashboard.py) writes the JSON files in [grafana/dashboards/](grafana/dashboards/), and Grafana loads them within 10 seconds of a change. Edits made in the Grafana UI are not saved to the files. Change the Python file and run `python3 grafana/build_dashboard.py` instead.

| Dashboard | uid | Device filter | Shows |
|---|---|---|---|
| Network overview | `innovera-network` | Several or All | Devices up and down, traffic, latency, errors, active alerts, every interface |
| Device overview | `innovera-device` | One device | Status, uptime, availability, latency, traffic and errors per interface, interface table |
| System overview | `innovera-system` | One server | CPU, memory, disk, load, network and disk throughput, filesystems |
| Historical trends | `innovera-trends` | Several or All (default last 7 days) | Availability and downtime per device, availability, traffic and latency trends |

Panel ids are fixed because the NOC app embeds panels by id ([frontend/lib/monitoring.ts](../frontend/lib/monitoring.ts)).

## Prometheus

**Retention.** Prometheus keeps 15 days of metrics by default. Set `PROMETHEUS_RETENTION` in `monitoring/.env` (for example `PROMETHEUS_RETENTION=30d`) and run `docker compose up -d` to change it.

**Recording rules.** [prometheus/rules/recording.yml](prometheus/rules/recording.yml) precomputes the series that long-range and SLA views need, so they read a few series instead of every raw sample:

| Rule | Meaning |
|---|---|
| `device:availability:avg_over_time_1h`, `..._1d` | Share of successful pings per device over the last hour or day (0 to 1) |
| `device:ping_rtt_seconds:last` | Ping round-trip time of successful pings |
| `device:if_in_bps:rate5m`, `device:if_out_bps:rate5m` | Total inbound and outbound traffic per device, bits per second |
| `device:if_errors:rate5m` | Interface errors per second per device |
| `device:cpu_utilisation:ratio`, `device:memory_utilisation:ratio` | Server CPU and memory use (0 to 1) |

The trends dashboard uses these rules and falls back to the raw metrics for periods recorded before the rules existed. Downtime is counted as failed pings × 15 seconds (the scrape interval), so periods when the stack was stopped count as unknown, not as downtime.

Alerting runs in Grafana (below), not in Prometheus: there is no Alertmanager in this stack, so Prometheus alerting rules would have nowhere to send notifications.

## Alerts

Alert rules are in [grafana/provisioning/alerting/rules.yml](grafana/provisioning/alerting/rules.yml):

| Rule | Severity | Fires when |
|---|---|---|
| Device unreachable | Critical | Every ping fails for 2 minutes |
| High ping latency | Major | Average round-trip time above 150 ms for 5 minutes |
| Interface errors | Minor | More than 1 interface error per second for 5 minutes |

No email contact point is configured yet, so alerts show in Grafana and on the NOC monitoring page but are not sent.
