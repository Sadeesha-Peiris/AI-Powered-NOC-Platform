#!/usr/bin/env python3

import json
import sys

from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

from status_collector import collect

KEY_FILE = Path(
    "/opt/noc-monitoring/config/collector.key"
)

ENDPOINT = (
    "http://192.168.56.1:3002"
    "/api/collector/status"
)


def forward():

    key = KEY_FILE.read_text().strip()

    data = collect()

    request = Request(
        ENDPOINT,
        data=json.dumps(data).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "X-Collector-Key": key
        },
        method="POST"
    )

    with urlopen(request, timeout=10) as response:
        result = json.load(response)

    if result.get("success") is not True:
        raise RuntimeError("Status forwarding rejected")

    if result.get("ignored"):
        print("Older or duplicate snapshot ignored")
        return

    print(
        "STATUS FORWARDING PASSED | "
        f"Hosts: {result['matchedHosts']} | "
        f"Services: {result['matchedServices']} | "
        f"Unmatched hosts: {len(result['unmatchedHosts'])} | "
        f"Unmatched services: {len(result['unmatchedServices'])}",
        flush=True
    )


if __name__ == "__main__":

    try:
        forward()

    except HTTPError as error:
        print(
            f"HTTP ERROR: {error.code}",
            file=sys.stderr
        )
        sys.exit(1)

    except (URLError, Exception) as error:
        print(
            f"FORWARDING FAILED: {error}",
            file=sys.stderr
        )
        sys.exit(1)
