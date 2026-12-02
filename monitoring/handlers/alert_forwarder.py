#!/usr/bin/env python3

import argparse
import json
import logging
import sqlite3
import subprocess
import sys
import time

from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

BASE = Path("/opt/noc-monitoring")

NORMALIZER = BASE / "handlers/alert_normalizer.py"
KEY_FILE = BASE / "config/collector.key"

DELIVERY_DB = Path(
    "/var/lib/noc-monitoring/delivery.db"
)

ENDPOINT = (
    "http://192.168.56.1:3002"
    "/api/alerts/ingest"
)

INTERVAL = 10

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(message)s"
)


def open_delivery_db():

    db = sqlite3.connect(DELIVERY_DB)

    db.execute("""
        CREATE TABLE IF NOT EXISTS delivered (
            event_id TEXT PRIMARY KEY,
            delivered_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
    """)

    db.commit()

    return db


def load_events():

    result = subprocess.run(
        [sys.executable, str(NORMALIZER), "jsonl"],
        capture_output=True,
        text=True,
        check=True
    )

    return [
        json.loads(line)
        for line in result.stdout.splitlines()
        if line.strip()
    ]


def send_event(event, api_key):

    request = Request(
        ENDPOINT,
        data=json.dumps(event).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "X-Collector-Key": api_key
        },
        method="POST"
    )

    with urlopen(request, timeout=10) as response:

        result = json.loads(
            response.read().decode("utf-8")
        )

        if response.status not in (200, 201):
            raise RuntimeError("Unexpected response")

        if "alertId" not in result:
            raise RuntimeError("Missing confirmation")

        return result


def forward_once(db, api_key):

    delivered = 0
    skipped = 0

    for event in load_events():

        event_id = event["eventId"]

        exists = db.execute("""
            SELECT 1 FROM delivered
            WHERE event_id = ?
        """, (event_id,)).fetchone()

        if exists:
            skipped += 1
            continue

        try:

            result = send_event(event, api_key)

            db.execute("""
                INSERT OR IGNORE INTO delivered (event_id)
                VALUES (?)
            """, (event_id,))

            db.commit()

            delivered += 1

            logging.info(
                "%s %s %s",
                "DUPLICATE_CONFIRMED"
                if result.get("duplicate")
                else "DELIVERED",
                event["deviceName"],
                event["eventType"]
            )

        except HTTPError as error:

            logging.error(
                "HTTP delivery failed: %s",
                error.code
            )

            return False

        except (
            URLError, TimeoutError,
            ValueError, RuntimeError, OSError
        ) as error:

            logging.error(
                "Delivery failed: %s", error
            )

            return False

    logging.info(
        "Delivered=%s Previously_confirmed=%s",
        delivered, skipped
    )

    return True


def main():

    parser = argparse.ArgumentParser()

    parser.add_argument(
        "--once", action="store_true"
    )

    args = parser.parse_args()

    api_key = KEY_FILE.read_text().strip()

    db = open_delivery_db()

    try:

        while True:

            try:
                success = forward_once(db, api_key)

            except (
                subprocess.CalledProcessError,
                ValueError, OSError, KeyError
            ) as error:

                logging.error(
                    "Forwarding cycle failed: %s",
                    error
                )

                success = False

            if args.once:
                return 0 if success else 1

            time.sleep(INTERVAL)

    finally:
        db.close()


if __name__ == "__main__":
    sys.exit(main())
