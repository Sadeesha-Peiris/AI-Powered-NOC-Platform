"""Generates the snmpsim data files for the simulated devices.

Run from anywhere:  python3 monitoring/simulator/generate.py
Writes data/<device>/public.snmprec (community "public").

Traffic counters use snmpsim's "numeric" variation in cumulative mode: each
poll adds rate x elapsed seconds plus random noise, so counters always grow.
"""
from pathlib import Path

DEVICES = {
    "core-router-01": {
        "descr": "Innovera core router (simulated) - RouterOS 7.16",
        "location": "Colombo DC, Rack A1",
        "uptime_days": 41,
        # name, alias, speed Mbps, in bytes/s, out bytes/s, oper status, errors/s
        "ifaces": [
            ("ge-0/0/0", "Uplink to ISP", 1000, 38_000_000, 21_000_000, 1, 0.0),
            ("ge-0/0/1", "To DIST-SWITCH-01", 1000, 24_000_000, 31_000_000, 1, 0.0),
            ("ge-0/0/2", "To EDGE-SWITCH-03", 1000, 0, 0, 2, 0.0),
            ("ge-0/0/3", "Management", 100, 120_000, 90_000, 1, 0.0),
        ],
    },
    "dist-switch-01": {
        "descr": "Innovera distribution switch (simulated) - 24-port L3",
        "location": "Colombo DC, Rack A3",
        "uptime_days": 17,
        "ifaces": [
            ("Gi1/0/1", "Uplink to CORE-ROUTER-01", 1000, 30_000_000, 23_000_000, 1, 0.0),
            ("Gi1/0/2", "To ACCESS-SWITCH-02", 1000, 9_000_000, 14_000_000, 1, 0.2),
            ("Gi1/0/3", "Server VLAN 10", 1000, 11_000_000, 6_500_000, 1, 0.0),
            ("Gi1/0/4", "Server VLAN 20", 1000, 4_200_000, 2_900_000, 1, 0.0),
            ("Gi1/0/5", "Wi-Fi controller", 1000, 2_500_000, 3_100_000, 1, 0.0),
            ("Gi1/0/6", "Spare", 1000, 0, 0, 2, 0.0),
        ],
    },
    "access-switch-02": {
        "descr": "Innovera access switch (simulated) - 8-port PoE",
        "location": "Colombo HQ, Floor 2",
        "uptime_days": 6,
        "ifaces": [
            ("Fa0/1", "Uplink to DIST-SWITCH-01", 100, 6_000_000, 4_100_000, 1, 1.5),
            ("Fa0/2", "Office PCs row A", 100, 900_000, 1_400_000, 1, 0.0),
            ("Fa0/3", "Office PCs row B", 100, 750_000, 1_100_000, 1, 0.0),
            ("Fa0/4", "Printer", 100, 40_000, 15_000, 1, 0.0),
            ("Fa0/5", "Access point 2A", 100, 1_800_000, 2_600_000, 1, 0.0),
            ("Fa0/6", "Access point 2B", 100, 1_200_000, 1_900_000, 1, 0.0),
            ("Fa0/7", "IP phones", 100, 60_000, 60_000, 1, 0.0),
            ("Fa0/8", "Unused", 100, 0, 0, 2, 0.0),
        ],
    },
}

SYS = "1.3.6.1.2.1.1"
IF = "1.3.6.1.2.1.2.2.1"
IFX = "1.3.6.1.2.1.31.1.1.1"
POLL = 15  # seconds between polls, used to size the noise


def counter(tag, rate):
    """Cumulative counter growing by about `rate` per second."""
    if rate <= 0:
        return f"{tag}|0"
    noise = max(1, int(rate * POLL * 0.35))
    return f"{tag}:numeric|cumulative=1,function=floor%0,rate=1,offset={rate},deviation={noise},wrap=1"


def records(dev, name):
    rows = []
    add = lambda oid, value: rows.append((tuple(int(p) for p in oid.split(".")), f"{oid}|{value}"))
    add(f"{SYS}.1.0", f"4|{dev['descr']}")
    add(f"{SYS}.2.0", "6|1.3.6.1.4.1.8072.3.2.10")
    add(f"{SYS}.3.0", f"67:numeric|rate=100,initial={dev['uptime_days'] * 8_640_000}")
    add(f"{SYS}.4.0", "4|network@innovera.online")
    add(f"{SYS}.5.0", f"4|{name.upper()}")
    add(f"{SYS}.6.0", f"4|{dev['location']}")
    add(f"{SYS}.7.0", "2|6")
    add("1.3.6.1.2.1.2.1.0", f"2|{len(dev['ifaces'])}")
    for i, (ifname, alias, mbps, rx, tx, oper, err) in enumerate(dev["ifaces"], start=1):
        pps_in, pps_out = rx / 700, tx / 700
        add(f"{IF}.1.{i}", f"2|{i}")
        add(f"{IF}.2.{i}", f"4|{ifname}")
        add(f"{IF}.3.{i}", "2|6")
        add(f"{IF}.4.{i}", "2|1500")
        add(f"{IF}.5.{i}", f"66|{min(mbps * 1_000_000, 4_294_967_295)}")
        add(f"{IF}.6.{i}", f"4x|0050569a{i:04x}")
        add(f"{IF}.7.{i}", f"2|{2 if alias in ('Spare', 'Unused') else 1}")
        add(f"{IF}.8.{i}", f"2|{oper}")
        add(f"{IF}.9.{i}", "67|1200")
        add(f"{IF}.10.{i}", counter(65, rx))
        add(f"{IF}.11.{i}", counter(65, pps_in))
        add(f"{IF}.13.{i}", counter(65, err * 0.5))
        add(f"{IF}.14.{i}", counter(65, err))
        add(f"{IF}.16.{i}", counter(65, tx))
        add(f"{IF}.17.{i}", counter(65, pps_out))
        add(f"{IF}.19.{i}", counter(65, err * 0.3))
        add(f"{IF}.20.{i}", counter(65, err * 0.4))
        add(f"{IFX}.1.{i}", f"4|{ifname}")
        add(f"{IFX}.6.{i}", counter(70, rx))
        add(f"{IFX}.7.{i}", counter(70, pps_in))
        add(f"{IFX}.10.{i}", counter(70, tx))
        add(f"{IFX}.11.{i}", counter(70, pps_out))
        add(f"{IFX}.15.{i}", f"66|{mbps}")
        add(f"{IFX}.18.{i}", f"4|{alias}")
    return [line for _, line in sorted(rows)]


def main():
    root = Path(__file__).resolve().parent / "data"
    for name, dev in DEVICES.items():
        out = root / name / "public.snmprec"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text("\n".join(records(dev, name)) + "\n")
        print(f"wrote {out}")


if __name__ == "__main__":
    main()
