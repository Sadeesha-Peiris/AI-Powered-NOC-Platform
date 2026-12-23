"""Builds the Innovera NOC Grafana dashboards (dashboards as code).

Run: python3 monitoring/grafana/build_dashboard.py
Writes dashboards/*.json: network-overview, device-overview, system-overview, historical-trends.
Panel ids are fixed: the NOC app embeds panels by id (see frontend/lib/monitoring.ts).
"""
import json
from pathlib import Path

DS = {"type": "prometheus", "uid": "prometheus"}
DEV = 'device=~"$device"'
GREEN, AMBER, RED = "green", "orange", "red"


def target(expr, legend="", ref="A", instant=False, table=False):
    t = {"datasource": DS, "expr": expr, "refId": ref, "legendFormat": legend or "__auto"}
    if instant:
        t.update(instant=True, range=False)
    if table:
        t["format"] = "table"
    return t


def steps(*pairs):
    return {"mode": "absolute", "steps": [{"color": c, "value": v} for v, c in pairs]}


def panel(pid, kind, title, desc, grid, targets, defaults=None, options=None, overrides=None, **extra):
    return {
        "id": pid, "type": kind, "title": title, "description": desc, "transparent": True,
        "datasource": DS, "gridPos": {"x": grid[0], "y": grid[1], "w": grid[2], "h": grid[3]},
        "targets": targets,
        "fieldConfig": {"defaults": defaults or {}, "overrides": overrides or []},
        "options": options or {}, **extra,
    }


def stat(pid, title, desc, x, expr, unit, thresholds, decimals=None):
    d = {"unit": unit, "thresholds": thresholds, "color": {"mode": "thresholds"}}
    if decimals is not None:
        d["decimals"] = decimals
    return panel(pid, "stat", title, desc, (x, 0, 6, 4), [target(expr)], d, {
        "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False},
        "colorMode": "value", "graphMode": "area", "textMode": "value", "justifyMode": "center",
        "orientation": "auto", "wideLayout": True, "showPercentChange": False,
    })


def series(unit, fill=12, floor=True):
    return {
        "unit": unit, **({"min": 0} if floor else {}), "color": {"mode": "palette-classic"},
        "custom": {"drawStyle": "line", "lineInterpolation": "smooth", "lineWidth": 2, "fillOpacity": fill,
                   "gradientMode": "opacity", "showPoints": "never", "axisBorderShow": False,
                   "spanNulls": True},
    }


TS_OPTIONS = {"legend": {"displayMode": "list", "placement": "bottom", "showLegend": True},
              "tooltip": {"mode": "multi", "sort": "desc"}}


def by_name(name, props):
    return {"matcher": {"id": "byName", "options": name}, "properties": [{"id": k, "value": v} for k, v in props.items()]}


network_panels = [
    stat(1, "Devices online", "Devices answering ping", 0,
         f'sum(probe_success{{job="ping",{DEV}}}) or vector(0)', "none", steps((None, GREEN))),
    stat(2, "Devices offline", "Devices not answering ping", 6,
         f'count(probe_success{{job="ping",{DEV}}} == 0) or vector(0)', "none", steps((None, GREEN), (1, RED))),
    stat(3, "Average latency", "Mean ping round-trip time of reachable devices", 12,
         f'avg(probe_icmp_duration_seconds{{job="ping",phase="rtt",{DEV}}} > 0)', "s",
         steps((None, GREEN), (0.05, AMBER), (0.15, RED)), 1),
    stat(4, "Total throughput", "Inbound plus outbound traffic on all interfaces", 18,
         f'(sum(rate(ifHCInOctets{{{DEV}}}[$__rate_interval])) + sum(rate(ifHCOutOctets{{{DEV}}}[$__rate_interval]))) * 8',
         "bps", steps((None, GREEN)), 1),

    panel(5, "state-timeline", "Device status", "Ping reachability over time", (0, 4, 24, 7),
          [target(f'probe_success{{job="ping",{DEV}}}', "{{device}}")],
          {"color": {"mode": "thresholds"}, "thresholds": steps((None, RED), (1, GREEN)),
           "mappings": [{"type": "value", "options": {"0": {"text": "Down", "color": RED}, "1": {"text": "Up", "color": GREEN}}}],
           "custom": {"fillOpacity": 80, "lineWidth": 0}},
          {"showValue": "never", "mergeValues": True, "rowHeight": 0.8, "alignValue": "left",
           "legend": {"showLegend": False}, "tooltip": {"mode": "single"}}),

    panel(6, "timeseries", "Traffic per device", "Inbound above the axis, outbound below", (0, 11, 12, 9),
          [target(f'sum by (device) (rate(ifHCInOctets{{{DEV}}}[$__rate_interval])) * 8', "{{device}} in", "A"),
           target(f'sum by (device) (rate(ifHCOutOctets{{{DEV}}}[$__rate_interval])) * 8', "{{device}} out", "B")],
          series("bps", floor=False), TS_OPTIONS,
          [{"matcher": {"id": "byFrameRefID", "options": "B"},
            "properties": [{"id": "custom.transform", "value": "negative-Y"}, {"id": "custom.lineStyle", "value": {"fill": "dash", "dash": [6, 4]}}]}]),

    panel(7, "timeseries", "Ping latency", "Round-trip time per device", (12, 11, 12, 9),
          [target(f'probe_icmp_duration_seconds{{job="ping",phase="rtt",{DEV}}} > 0', "{{device}}")],
          series("s", 0), TS_OPTIONS),

    panel(8, "timeseries", "Interface errors and discards", "Packets per second dropped or received with errors", (0, 20, 12, 8),
          [target(f'sum by (device) (rate(ifInErrors{{{DEV}}}[$__rate_interval]) + rate(ifOutErrors{{{DEV}}}[$__rate_interval]))', "{{device}} errors", "A"),
           target(f'sum by (device) (rate(ifInDiscards{{{DEV}}}[$__rate_interval]) + rate(ifOutDiscards{{{DEV}}}[$__rate_interval]))', "{{device}} discards", "B")],
          series("suffix: p/s") | {"decimals": 1}, TS_OPTIONS),

    panel(9, "alertlist", "Active alerts", "Firing and pending alert rules", (12, 20, 12, 8), [], {}, {
        "viewMode": "list", "groupMode": "default", "groupBy": [], "maxItems": 10, "sortOrder": 1,
        "dashboardAlerts": False, "alertName": "", "alertInstanceLabelFilter": "", "folder": None,
        "stateFilter": {"firing": True, "pending": True, "noData": False, "normal": False, "error": True}},
        datasource=None),

    panel(10, "table", "Interfaces", "Current state of every polled interface", (0, 28, 24, 12),
          [target(f'max by (device, ifName, ifAlias) (ifOperStatus{{{DEV}}})', ref="A", instant=True, table=True),
           target(f'max by (device, ifName, ifAlias) (ifHighSpeed{{{DEV}}})', ref="B", instant=True, table=True),
           target(f'max by (device, ifName, ifAlias) (rate(ifHCInOctets{{{DEV}}}[5m]) * 8)', ref="C", instant=True, table=True),
           target(f'max by (device, ifName, ifAlias) (rate(ifHCOutOctets{{{DEV}}}[5m]) * 8)', ref="D", instant=True, table=True),
           target(f'max by (device, ifName, ifAlias) (rate(ifInErrors{{{DEV}}}[5m]) + rate(ifOutErrors{{{DEV}}}[5m]))', ref="E", instant=True, table=True)],
          {"custom": {"align": "auto", "cellOptions": {"type": "auto"}, "filterable": False, "minWidth": 80}},
          {"showHeader": True, "cellHeight": "sm", "footer": {"show": False}, "sortBy": [{"displayName": "Device", "desc": False}]},
          [by_name("Status", {"mappings": [{"type": "value", "options": {
               "1": {"text": "Up", "color": GREEN}, "2": {"text": "Down", "color": RED}, "3": {"text": "Testing", "color": AMBER},
               "5": {"text": "Dormant", "color": AMBER}, "7": {"text": "Lower layer down", "color": RED}}}],
               "custom.cellOptions": {"type": "color-text"}, "custom.width": 110}),
           by_name("Speed", {"unit": "Mbits", "custom.width": 110}),
           by_name("In", {"unit": "bps", "decimals": 1, "custom.width": 120}),
           by_name("Out", {"unit": "bps", "decimals": 1, "custom.width": 120}),
           by_name("Errors", {"unit": "suffix: p/s", "decimals": 2, "custom.width": 110, "thresholds": steps((None, "text"), (0.5, AMBER), (2, RED)),
                              "custom.cellOptions": {"type": "color-text"}}),
           by_name("Device", {"custom.width": 180}),
           by_name("Interface", {"custom.width": 120})],
          transformations=[
              {"id": "merge", "options": {}},
              {"id": "organize", "options": {
                  "excludeByName": {"Time": True},
                  "indexByName": {"device": 0, "ifName": 1, "ifAlias": 2, "Value #A": 3, "Value #B": 4, "Value #C": 5, "Value #D": 6, "Value #E": 7},
                  "renameByName": {"device": "Device", "ifName": "Interface", "ifAlias": "Description", "Value #A": "Status",
                                   "Value #B": "Speed", "Value #C": "In", "Value #D": "Out", "Value #E": "Errors"}}},
          ]),
]

# ---------------------------------------------------------------- shared helpers for the other dashboards

def tile(pid, title, desc, x, expr, unit, thresholds, decimals=None, mappings=None, graph=True, color="value"):
    p = stat(pid, title, desc, x, expr, unit, thresholds, decimals)
    if mappings:
        p["fieldConfig"]["defaults"]["mappings"] = mappings
    p["options"]["graphMode"] = "area" if graph else "none"
    p["options"]["colorMode"] = color
    return p


UP_DOWN = [{"type": "value", "options": {"0": {"text": "Down", "color": RED}, "1": {"text": "Up", "color": GREEN}}}]
AVAILABILITY = steps((None, RED), (99, AMBER), (99.9, GREEN))
NEG_B = [{"matcher": {"id": "byFrameRefID", "options": "B"},
          "properties": [{"id": "custom.transform", "value": "negative-Y"},
                         {"id": "custom.lineStyle", "value": {"fill": "dash", "dash": [6, 4]}}]}]
TABLE_DEFAULTS = {"custom": {"align": "auto", "cellOptions": {"type": "auto"}, "filterable": False, "minWidth": 80}}
TABLE_OPTIONS = {"showHeader": True, "cellHeight": "sm", "footer": {"show": False}}


def variable(query, multi, default=None):
    v = {"name": "device", "label": "Device", "type": "query", "datasource": DS,
         "query": {"qryType": 1, "query": query, "refId": "devices"}, "definition": query,
         "refresh": 2, "sort": 1, "multi": multi, "includeAll": multi}
    if multi:
        v.update(allValue=".*", current={"selected": True, "text": ["All"], "value": ["$__all"]})
    elif default:
        v["current"] = {"selected": True, "text": default, "value": default}
    return v


def dashboard(uid, title, desc, tags, panels, var, time_from="now-1h", refresh="10s"):
    return {
        "uid": uid, "title": title, "description": desc, "tags": ["innovera", *tags],
        "timezone": "browser", "editable": True, "graphTooltip": 1, "refresh": refresh,
        "time": {"from": time_from, "to": "now"},
        "timepicker": {"refresh_intervals": ["10s", "30s", "1m", "5m", "15m"]},
        "schemaVersion": 41, "version": 1,
        "templating": {"list": [var]}, "annotations": {"list": []}, "panels": panels,
    }


PING_DEVICES = 'label_values(probe_success{job="ping"}, device)'

# ---------------------------------------------------------------- 1. Network overview (uid innovera-network)

network = dashboard("innovera-network", "Network overview",
                    "Innovera NOC: reachability, traffic, latency and interface health of network devices",
                    ["network", "snmp"], network_panels, variable(PING_DEVICES, True))

# ---------------------------------------------------------------- 2. Device overview (uid innovera-device)

ONE = 'device="$device"'
device_panels = [
    tile(1, "Status", "Whether the device answers ping", 0, f'probe_success{{job="ping",{ONE}}}', "none",
         steps((None, RED), (1, GREEN)), mappings=UP_DOWN, graph=False),
    tile(2, "Uptime", "Time since the device last restarted (SNMP sysUpTime)", 6,
         f'sysUpTime{{{ONE}}} / 100', "dtdurations", steps((None, "text")), graph=False),
    tile(3, "Availability", "Share of successful pings over the selected time range", 12,
         f'avg_over_time(probe_success{{job="ping",{ONE}}}[$__range]) * 100', "percent", AVAILABILITY, 2, graph=False),
    tile(4, "Latency", "Latest ping round-trip time", 18,
         f'probe_icmp_duration_seconds{{job="ping",phase="rtt",{ONE}}} > 0', "s", steps((None, GREEN), (0.05, AMBER), (0.15, RED)), 1),

    panel(5, "timeseries", "Traffic per interface", "Inbound above the axis, outbound below", (0, 4, 12, 9),
          [target(f'rate(ifHCInOctets{{{ONE}}}[$__rate_interval]) * 8 > 0', "{{ifName}} in", "A"),
           target(f'rate(ifHCOutOctets{{{ONE}}}[$__rate_interval]) * 8 > 0', "{{ifName}} out", "B")],
          series("bps", floor=False), TS_OPTIONS, NEG_B),
    panel(6, "timeseries", "Ping latency", "Round-trip time", (12, 4, 12, 9),
          [target(f'probe_icmp_duration_seconds{{job="ping",phase="rtt",{ONE}}} > 0', "{{device}}")],
          series("s", 0), TS_OPTIONS),
    panel(7, "timeseries", "Interface errors and discards", "Packets per second dropped or received with errors", (0, 13, 12, 8),
          [target(f'sum by (ifName) (rate(ifInErrors{{{ONE}}}[$__rate_interval]) + rate(ifOutErrors{{{ONE}}}[$__rate_interval]))', "{{ifName}} errors", "A"),
           target(f'sum by (ifName) (rate(ifInDiscards{{{ONE}}}[$__rate_interval]) + rate(ifOutDiscards{{{ONE}}}[$__rate_interval]))', "{{ifName}} discards", "B")],
          series("suffix: p/s") | {"decimals": 1}, TS_OPTIONS),
    panel(8, "state-timeline", "Reachability", "Ping result over time", (12, 13, 12, 8),
          [target(f'probe_success{{job="ping",{ONE}}}', "Ping"), target(f'up{{job="snmp",{ONE}}}', "SNMP polling", "B")],
          {"color": {"mode": "thresholds"}, "thresholds": steps((None, RED), (1, GREEN)), "mappings": UP_DOWN,
           "custom": {"fillOpacity": 80, "lineWidth": 0}},
          {"showValue": "never", "mergeValues": True, "rowHeight": 0.7, "alignValue": "left",
           "legend": {"showLegend": False}, "tooltip": {"mode": "single"}}),
    panel(9, "table", "Interfaces", "Current state of each interface on this device", (0, 21, 24, 10),
          [target(f'max by (ifName, ifAlias) (ifOperStatus{{{ONE}}})', ref="A", instant=True, table=True),
           target(f'max by (ifName, ifAlias) (ifHighSpeed{{{ONE}}})', ref="B", instant=True, table=True),
           target(f'max by (ifName, ifAlias) (rate(ifHCInOctets{{{ONE}}}[5m]) * 8)', ref="C", instant=True, table=True),
           target(f'max by (ifName, ifAlias) (rate(ifHCOutOctets{{{ONE}}}[5m]) * 8)', ref="D", instant=True, table=True),
           target(f'max by (ifName, ifAlias) (rate(ifInErrors{{{ONE}}}[5m]) + rate(ifOutErrors{{{ONE}}}[5m]))', ref="E", instant=True, table=True)],
          TABLE_DEFAULTS, TABLE_OPTIONS | {"sortBy": [{"displayName": "Interface", "desc": False}]},
          [by_name("Status", {"mappings": [{"type": "value", "options": {
               "1": {"text": "Up", "color": GREEN}, "2": {"text": "Down", "color": RED}, "3": {"text": "Testing", "color": AMBER},
               "5": {"text": "Dormant", "color": AMBER}, "7": {"text": "Lower layer down", "color": RED}}}],
               "custom.cellOptions": {"type": "color-text"}, "custom.width": 110}),
           by_name("Speed", {"unit": "Mbits", "custom.width": 110}),
           by_name("In", {"unit": "bps", "decimals": 1, "custom.width": 120}),
           by_name("Out", {"unit": "bps", "decimals": 1, "custom.width": 120}),
           by_name("Errors", {"unit": "suffix: p/s", "decimals": 2, "custom.width": 110,
                              "thresholds": steps((None, "text"), (0.5, AMBER), (2, RED)), "custom.cellOptions": {"type": "color-text"}}),
           by_name("Interface", {"custom.width": 120})],
          transformations=[
              {"id": "merge", "options": {}},
              {"id": "organize", "options": {
                  "excludeByName": {"Time": True},
                  "indexByName": {"ifName": 0, "ifAlias": 1, "Value #A": 2, "Value #B": 3, "Value #C": 4, "Value #D": 5, "Value #E": 6},
                  "renameByName": {"ifName": "Interface", "ifAlias": "Description", "Value #A": "Status", "Value #B": "Speed",
                                   "Value #C": "In", "Value #D": "Out", "Value #E": "Errors"}}}]),
]
device = dashboard("innovera-device", "Device overview", "Innovera NOC: status, availability, traffic and interfaces of one device",
                   ["device", "snmp"], device_panels, variable(PING_DEVICES, False, "CORE-ROUTER-01"))

# ---------------------------------------------------------------- 3. System overview (uid innovera-system)
# node_exporter's own "device" label (NIC or disk name) is renamed exported_device, because
# Prometheus attaches our device label (the server name) to every series.

FS = f'{ONE},fstype!~"tmpfs|overlay|squashfs|ramfs|devtmpfs|nsfs|tracefs|autofs|fuse.*|virtiofs|9p|vfat",mountpoint!~"/(run|sys|proc|dev|mnt|Users|Volumes|var/lib)(/.*)?"'
NIC = f'{ONE},exported_device!~"lo|veth.*|docker.*|br-.*|cni.*|flannel.*"'
DISK = f'{ONE},exported_device!~"loop.*|ram.*|sr.*|dm-.*|zram.*"'
PCT = steps((None, GREEN), (70, AMBER), (90, RED))
system_panels = [
    tile(1, "CPU usage", "Share of CPU time not idle, all cores", 0,
         f'100 * (1 - avg(rate(node_cpu_seconds_total{{mode="idle",{ONE}}}[$__rate_interval])))', "percent", PCT, 1),
    tile(2, "Memory usage", "Memory in use, excluding reclaimable cache", 6,
         f'100 * (1 - node_memory_MemAvailable_bytes{{{ONE}}} / node_memory_MemTotal_bytes{{{ONE}}})', "percent", PCT, 1),
    tile(3, "Root disk usage", "Space used on the root filesystem", 12,
         f'100 * (1 - node_filesystem_avail_bytes{{{ONE},mountpoint="/"}} / node_filesystem_size_bytes{{{ONE},mountpoint="/"}})', "percent", PCT, 1),
    tile(4, "Load (1 min)", "Average number of runnable processes over 1 minute", 18,
         f'node_load1{{{ONE}}}', "none", steps((None, GREEN), (2, AMBER), (4, RED)), 2),

    panel(5, "timeseries", "CPU usage by type", "Percent of total CPU, stacked", (0, 4, 12, 9),
          [target(f'100 * sum by (mode) (rate(node_cpu_seconds_total{{mode!="idle",{ONE}}}[$__rate_interval])) / scalar(count(node_cpu_seconds_total{{mode="idle",{ONE}}}))', "{{mode}}")],
          series("percent", 40) | {"max": 100, "custom": series("percent", 40)["custom"] | {"stacking": {"mode": "normal", "group": "A"}}}, TS_OPTIONS),
    panel(6, "timeseries", "Memory", "Used and cached memory", (12, 4, 12, 9),
          [target(f'node_memory_MemTotal_bytes{{{ONE}}} - node_memory_MemAvailable_bytes{{{ONE}}}', "Used", "A"),
           target(f'node_memory_Cached_bytes{{{ONE}}} + node_memory_Buffers_bytes{{{ONE}}}', "Cache and buffers", "B"),
           target(f'node_memory_MemTotal_bytes{{{ONE}}}', "Total", "C")],
          series("bytes"), TS_OPTIONS,
          [{"matcher": {"id": "byFrameRefID", "options": "C"},
            "properties": [{"id": "custom.fillOpacity", "value": 0}, {"id": "custom.lineStyle", "value": {"fill": "dash", "dash": [6, 4]}},
                           {"id": "color", "value": {"mode": "fixed", "fixedColor": "text"}}]}]),
    panel(7, "timeseries", "Network traffic", "Received above the axis, sent below", (0, 13, 12, 8),
          [target(f'rate(node_network_receive_bytes_total{{{NIC}}}[$__rate_interval]) * 8', "{{exported_device}} received", "A"),
           target(f'rate(node_network_transmit_bytes_total{{{NIC}}}[$__rate_interval]) * 8', "{{exported_device}} sent", "B")],
          series("bps", floor=False), TS_OPTIONS, NEG_B),
    panel(8, "timeseries", "Disk throughput", "Read above the axis, write below", (12, 13, 12, 8),
          [target(f'rate(node_disk_read_bytes_total{{{DISK}}}[$__rate_interval])', "{{exported_device}} read", "A"),
           target(f'rate(node_disk_written_bytes_total{{{DISK}}}[$__rate_interval])', "{{exported_device}} write", "B")],
          series("Bps", floor=False), TS_OPTIONS, NEG_B),
    panel(9, "table", "Filesystems", "Size and usage of each mounted filesystem", (0, 21, 24, 8),
          [target(f'max by (mountpoint, fstype) (node_filesystem_size_bytes{{{FS}}})', ref="A", instant=True, table=True),
           target(f'max by (mountpoint, fstype) (node_filesystem_size_bytes{{{FS}}} - node_filesystem_avail_bytes{{{FS}}})', ref="B", instant=True, table=True),
           target(f'max by (mountpoint, fstype) (node_filesystem_avail_bytes{{{FS}}})', ref="C", instant=True, table=True),
           target(f'max by (mountpoint, fstype) (100 * (1 - node_filesystem_avail_bytes{{{FS}}} / node_filesystem_size_bytes{{{FS}}}))', ref="D", instant=True, table=True)],
          TABLE_DEFAULTS, TABLE_OPTIONS | {"sortBy": [{"displayName": "Mount point", "desc": False}]},
          [by_name("Size", {"unit": "bytes", "decimals": 1}), by_name("Used", {"unit": "bytes", "decimals": 1}),
           by_name("Available", {"unit": "bytes", "decimals": 1}),
           by_name("Used %", {"unit": "percent", "decimals": 1, "min": 0, "max": 100, "thresholds": PCT, "color": {"mode": "thresholds"},
                              "custom.cellOptions": {"type": "gauge", "mode": "basic", "valueDisplayMode": "text"}})],
          transformations=[
              {"id": "merge", "options": {}},
              {"id": "organize", "options": {
                  "excludeByName": {"Time": True},
                  "indexByName": {"mountpoint": 0, "fstype": 1, "Value #A": 2, "Value #B": 3, "Value #C": 4, "Value #D": 5},
                  "renameByName": {"mountpoint": "Mount point", "fstype": "Type", "Value #A": "Size", "Value #B": "Used",
                                   "Value #C": "Available", "Value #D": "Used %"}}}]),
]
system = dashboard("innovera-system", "System overview", "Innovera NOC: CPU, memory, disk and network of monitored servers (node_exporter)",
                   ["system", "server"], system_panels, variable('label_values(node_uname_info, device)', False, "NOC-SERVER-01"))

# ---------------------------------------------------------------- 4. Historical trends (uid innovera-trends)
# Long-range series read the recording rules in prometheus/rules/recording.yml. Each falls back
# (`or`) to the raw metric for periods before the rule existed, so history is never blank.
# The outer `max by` merges both halves into one series per device (they differ only in metric name).
# Downtime counts failed pings x 15 s (the ping scrape interval), so gaps with no data count as unknown, not down.

AVAIL_1H = f'max by (device, site, kind, ip) (device:availability:avg_over_time_1h{{{DEV}}} or avg_over_time(probe_success{{job="ping",{DEV}}}[1h]))'
IN_BPS = f'max by (device, site, kind, ip) (device:if_in_bps:rate5m{{{DEV}}} or sum by (device, site, kind, ip) (rate(ifHCInOctets{{job="snmp",{DEV}}}[5m])) * 8)'
OUT_BPS = f'max by (device, site, kind, ip) (device:if_out_bps:rate5m{{{DEV}}} or sum by (device, site, kind, ip) (rate(ifHCOutOctets{{job="snmp",{DEV}}}[5m])) * 8)'
RTT = f'max by (device, site, kind, ip) (device:ping_rtt_seconds:last{{{DEV}}} or max by (device, site, kind, ip) (probe_icmp_duration_seconds{{job="ping",phase="rtt",{DEV}}} > 0))'
DOWN_S = f'(count_over_time(probe_success{{job="ping",{DEV}}}[$__range]) - sum_over_time(probe_success{{job="ping",{DEV}}}[$__range])) * 15'
MEAN_RTT = (f'(sum_over_time(probe_icmp_duration_seconds{{job="ping",phase="rtt",{DEV}}}[$__range])'
            f' / ignoring(phase) sum_over_time(probe_success{{job="ping",{DEV}}}[$__range])) > 0')

trends_panels = [
    tile(1, "Overall availability", "Average availability of all selected devices over the range", 0,
         f'avg(avg_over_time(probe_success{{job="ping",{DEV}}}[$__range])) * 100', "percent", AVAILABILITY, 2, graph=False),
    tile(2, "Total downtime", "Combined time devices failed ping over the range (failed pings x 15 s)", 6,
         f'sum({DOWN_S})', "dtdurations", steps((None, "text")), graph=False),
    tile(3, "Peak throughput", "Highest 5-minute total traffic over the range", 12,
         f'max_over_time((sum({IN_BPS}) + sum({OUT_BPS}))[$__range:5m])', "bps", steps((None, "text")), 1, graph=False),
    tile(4, "Average latency", "Mean ping round-trip time over the range", 18,
         f'avg({MEAN_RTT})', "s", steps((None, GREEN), (0.05, AMBER), (0.15, RED)), 1, graph=False),

    panel(5, "bargauge", "Availability by device", "Share of successful pings over the selected range", (0, 4, 24, 7),
          [target(f'avg_over_time(probe_success{{job="ping",{DEV}}}[$__range]) * 100', "{{device}}", instant=True)],
          {"unit": "percent", "decimals": 2, "min": 0, "max": 100, "thresholds": AVAILABILITY, "color": {"mode": "thresholds"}},
          {"displayMode": "basic", "orientation": "horizontal", "valueMode": "color", "showUnfilled": True, "namePlacement": "left",
           "sizing": "auto", "minVizHeight": 16, "maxVizHeight": 24,
           "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}}),
    panel(6, "timeseries", "Availability trend", "Hourly availability per device", (0, 11, 12, 9),
          [target(f'{AVAIL_1H} * 100', "{{device}}")],
          series("percent", 0) | {"max": 100, "decimals": 1}, TS_OPTIONS, interval="1h"),
    panel(7, "timeseries", "Traffic trend", "Inbound above the axis, outbound below (5-minute averages)", (12, 11, 12, 9),
          [target(IN_BPS, "{{device}} in", "A"), target(OUT_BPS, "{{device}} out", "B")],
          series("bps", floor=False), TS_OPTIONS, NEG_B, interval="5m"),
    panel(8, "timeseries", "Latency trend", "Ping round-trip time per device (5-minute samples)", (0, 20, 12, 9),
          [target(RTT, "{{device}}")],
          series("s", 0), TS_OPTIONS, interval="5m"),
    panel(9, "bargauge", "Downtime by device", "Time each device failed ping over the selected range (failed pings x 15 s)", (12, 20, 12, 9),
          [target(DOWN_S, "{{device}}", instant=True)],
          {"unit": "dtdurations", "min": 0, "thresholds": steps((None, GREEN), (60, AMBER), (3600, RED)), "color": {"mode": "thresholds"}},
          {"displayMode": "basic", "orientation": "horizontal", "valueMode": "color", "showUnfilled": True, "namePlacement": "left",
           "sizing": "auto", "minVizHeight": 16, "maxVizHeight": 24,
           "reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}}),
]
trends = dashboard("innovera-trends", "Historical trends", "Innovera NOC: availability, traffic and latency over days and weeks",
                   ["trends", "sla"], trends_panels, variable(PING_DEVICES, True), time_from="now-7d", refresh="1m")

from dashboard_query_overrides import apply_query_overrides

# ---------------------------------------------------------------- write

out_dir = Path(__file__).resolve().parent / "dashboards"
for name, board in [("network-overview", network), ("device-overview", device),
                    ("system-overview", system), ("historical-trends", trends)]:
    board = apply_query_overrides(name, board)
    out = out_dir / f"{name}.json"
    out.write_text(json.dumps(board, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote {out}")
