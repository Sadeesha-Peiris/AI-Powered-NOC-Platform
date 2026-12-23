import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OVERRIDES = ROOT / "query-overrides.json"

PANELS = {
    "network-overview": {4, 6, 8, 10},
    "device-overview": {5, 7, 8, 9},
    "netdata-performance": set(range(1, 8)),
}

def capture():
    result = {}

    for name, ids in PANELS.items():
        board = json.loads(
            (ROOT / "dashboards" / f"{name}.json").read_text(encoding="utf-8")
        )

        entry = {
            "panels": {
                str(panel["id"]): panel["targets"]
                for panel in board["panels"]
                if panel["id"] in ids
            }
        }

        if name == "netdata-performance":
            variable = next(
                v for v in board["templating"]["list"]
                if v["name"] == "device"
            )

            entry["device_variable"] = {
                key: variable[key]
                for key in ("query", "definition", "refresh")
                if key in variable
            }

        result[name] = entry

    OVERRIDES.write_text(
        json.dumps(result, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8"
    )

def apply_query_overrides(name, board):
    overrides = json.loads(OVERRIDES.read_text(encoding="utf-8"))
    entry = overrides.get(name, {})

    for panel in board["panels"]:
        targets = entry.get("panels", {}).get(str(panel["id"]))

        if targets is not None:
            panel["targets"] = targets

    if "device_variable" in entry:
        for variable in board["templating"]["list"]:
            if variable["name"] == "device":
                variable.update(entry["device_variable"])

    return board

if __name__ == "__main__":
    capture()
