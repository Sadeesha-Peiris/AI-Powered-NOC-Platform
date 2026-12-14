#!/usr/bin/env python3
from object_metadata import collect_metadata
import json
import re
from pathlib import Path
from datetime import datetime, timezone

STATUS_FILE = Path(
    "/usr/local/nagios/var/status.dat"
)

COLLECTOR_ID = "nocserver"

HOST_STATES = {
    0: "UP",
    1: "DOWN",
    2: "UNREACHABLE"
}

SERVICE_STATES = {
    0: "OK",
    1: "WARNING",
    2: "CRITICAL",
    3: "UNKNOWN"
}


def timestamp(value):
    value = int(value or 0)

    if value <= 0:
        return None

    return datetime.fromtimestamp(
        value, timezone.utc
    ).isoformat()


def parse_status(text):

    hosts = []
    services = []

    pattern = re.compile(
        r"^(hoststatus|servicestatus)\s*\{\s*$"
        r"(.*?)^\s*\}\s*$",
        re.MULTILINE | re.DOTALL
    )

    for match in pattern.finditer(text):

        object_type, content = match.groups()

        fields = {}

        for line in content.splitlines():

            if "=" in line:
                key, value = line.strip().split("=", 1)
                fields[key] = value

        checked = fields.get("has_been_checked") == "1"

        states = (
            HOST_STATES
            if object_type == "hoststatus"
            else SERVICE_STATES
        )

        status = (
            states.get(
                int(fields.get("current_state", -1)),
                "UNKNOWN"
            )
            if checked
            else "PENDING"
        )

        record = {
            "hostName": fields["host_name"],
            "status": status,
            "hasBeenChecked": checked,
            "stateType": (
                None if not checked else
                "HARD" if fields.get("state_type") == "1"
                else "SOFT"
            ),
            "currentAttempt": int(
                fields.get("current_attempt", 0)
            ),
            "maxAttempts": int(
                fields.get("max_attempts", 0)
            ),
            "lastCheck": timestamp(
                fields.get("last_check")
            ),
            "nextCheck": timestamp(
                fields.get("next_check")
            ),
            "pluginOutput": fields.get(
                "plugin_output", ""
            ),
            "latency": float(
                fields.get("check_latency", 0)
            ),
            "executionTime": float(
                fields.get("check_execution_time", 0)
            )
        }

        if object_type == "hoststatus":
            hosts.append(record)

        else:
            record["serviceName"] = fields[
                "service_description"
            ]

            services.append(record)

    if not hosts:
        raise ValueError("No host statuses found")

    return hosts, services


def collect():

    with STATUS_FILE.open() as file:
        text = file.read()

    hosts, services = parse_status(text)
    metadata = collect_metadata()

    return {
        "schemaVersion": 1,
        "collectorId": COLLECTOR_ID,
        "collectedAt": datetime.now(
            timezone.utc
        ).isoformat(),
        "hosts": hosts,
        "services": services,
        "metadata": metadata
    }


if __name__ == "__main__":
    print(json.dumps(collect(), indent=2))
