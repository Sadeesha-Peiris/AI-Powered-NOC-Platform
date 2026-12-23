import json
from pathlib import Path

DS = {"type": "prometheus", "uid": "prometheus"}

selector = (
    'job="netdata",environment="lab",'
    'device=~"${device:regex}"'
)


def metric(name, extra=""):
    labels = selector + ("," + extra if extra else "")
    return f"{name}{{{labels}}}"


cpu = "100 - " + metric(
    "netdata_system_cpu_percentage_average",
    'dimension="idle"'
)

ram_used = metric(
    "netdata_system_ram_MiB_average",
    'dimension="used"'
)

ram_all = metric("netdata_system_ram_MiB_average")

group = "by (device, collector_id, instance)"

ram_percent = (
    f"100 * sum {group} ({ram_used})"
    f" / sum {group} ({ram_all})"
)

uptime = metric("netdata_system_uptime_seconds_average")


def panel(id, title, kind, expr, unit, x, y, w, h,
          legend=""):

    return {
        "id": id,
        "title": title,
        "type": kind,
        "datasource": DS,
        "gridPos": {"x": x, "y": y, "w": w, "h": h},
        "targets": [{
            "refId": "A",
            "datasource": DS,
            "expr": expr,
            "legendFormat": legend,
            "instant": kind == "stat"
        }],
        "fieldConfig": {
            "defaults": {"unit": unit},
            "overrides": []
        },
       "options": {
    "colorMode": "none" if id == 3 else "value",
    "reduceOptions": {
                "calcs": ["lastNotNull"],
                "values": False
            }
        } if kind == "stat" else {}
    }


dashboard = {
    "id": None,
    "uid": "innovera-netdata",
    "title": "Netdata Performance",
    "description": "Real performance metrics from the lab Netdata collector",
    "schemaVersion": 39,
    "version": 1,
    "refresh": "15s",
    "time": {"from": "now-1h", "to": "now"},
    "tags": ["netdata", "noc", "lab"],
    "templating": {
        "list": [{
            "name": "device",
            "label": "Device",
            "type": "query",
            "datasource": DS,
            "query": 'label_values(up{job="netdata",environment="lab"},device)',
            "refresh": 1,
            "multi": False,
            "includeAll": False,
            "current": {
                "text": "localhost",
                "value": "localhost"
            }
        }]
    },
    "panels": [
        panel(1, "CPU utilization", "stat",
              cpu, "percent", 0, 0, 8, 5),

        panel(2, "Memory utilization", "stat",
              ram_percent, "percent", 8, 0, 8, 5),

        panel(3, "System uptime", "stat",
              uptime, "s", 16, 0, 8, 5),

        panel(4, "CPU history", "timeseries",
      cpu, "percent", 0, 5, 12, 8,
      "CPU utilization"),

        panel(5, "Memory breakdown", "timeseries",
              ram_all, "suffix:MiB", 12, 5, 12, 8,
              "{{dimension}}"),

        panel(6, "Disk throughput", "timeseries",
              "abs(" + metric(
                  "netdata_system_io_KiB_persec_average"
              ) + ")",
              "suffix:KiB/s", 0, 13, 12, 8,
              "{{dimension}}"),

        panel(7, "Network throughput", "timeseries",
              "abs(" + metric(
                  "netdata_system_net_kilobits_persec_average"
              ) + ")",
              "suffix:kb/s", 12, 13, 12, 8,
              "{{dimension}}")
    ]
}

from dashboard_query_overrides import apply_query_overrides

dashboard = apply_query_overrides("netdata-performance", dashboard)

output = (
    Path(__file__).parent /
    "dashboards/netdata-performance.json"
)

output.write_text(
    json.dumps(dashboard, indent=2) + "\n",
    encoding="utf-8"
)

print("NETDATA DASHBOARD GENERATED")