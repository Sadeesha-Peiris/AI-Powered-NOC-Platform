import argparse
import json
import re
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("settings")
parser.add_argument("config")
parser.add_argument("--apply", action="store_true")
parser.add_argument("--allow-no-match", action="store_true")
args = parser.parse_args()

settings = json.loads(Path(args.settings).read_text())
config = Path(args.config)

if settings["collectorId"] != "nocserver":
    raise ValueError("Collector mismatch")

original = config.read_text()

services = {
    (s["host_name"], s["service_name"]): s
    for s in settings["services"]
}

devices = {
    d["name"]: d
    for d in settings["devices"]
}

changes = []


def get_field(block, field):
    match = re.search(
        rf"(?m)^[ \t]*{field}[ \t]+([^;\n]+)",
        block
    )
    return match.group(1).strip() if match else None


def set_field(block, field, value):
    pattern = rf"(?m)^[ \t]*{field}[ \t]+[^\n]+"

    line = f"    {field:<25} {value}"

    if re.search(pattern, block):
        return re.sub(pattern, line, block)

    return block[:-1].rstrip() + "\n" + line + "\n}"


def update(match):
    kind = match.group(1)
    block = match.group(0)

    if get_field(block, "register") == "0":
        return block

    host = get_field(block, "host_name")

    if kind == "host":
        selected = devices.get(host)
        label = host
    else:
        service = get_field(block, "service_description")
        selected = services.get((host, service))
        label = f"{host}/{service}"

    if not selected:
        return block

    limits = {
        "check_interval_seconds": (10, 86400),
        "retry_interval_seconds": (10, 3600),
        "max_check_attempts": (1, 20)
    }

    for key, (minimum, maximum) in limits.items():
        value = selected[key]

        if type(value) is not int or not minimum <= value <= maximum:
            raise ValueError(f"Invalid setting: {key}")

    block = set_field(
        block,
        "check_interval",
        f'{selected["check_interval_seconds"] / 60:.8f}'
    )

    block = set_field(
        block,
        "retry_interval",
        f'{selected["retry_interval_seconds"] / 60:.8f}'
    )

    block = set_field(
        block,
        "max_check_attempts",
        selected["max_check_attempts"]
    )

    changes.append(label)

    return block


updated = re.sub(
    r"(?ms)^[ \t]*define[ \t]+(host|service)\s*\{[^{}]*\}",
    update,
    original
)

for item in changes:
    print("Matched:", item)

print("Matched definitions:", len(changes))

if not changes and not args.allow_no_match:
    raise SystemExit("No matching definitions found")

if args.apply:
    config.write_text(updated)
    print("SETTINGS APPLIED")
else:
    print("PREVIEW ONLY - Configuration unchanged")
