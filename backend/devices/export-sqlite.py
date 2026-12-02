import sqlite3
import json
from pathlib import Path

base = Path(__file__).resolve().parent

source = base / "data" / "noc.db"
target = base / "data" / "sqlite-migration.json"

if not source.is_file():
    raise FileNotFoundError(source)

db = sqlite3.connect(
    source.as_uri() + "?mode=ro",
    uri=True
)

db.row_factory = sqlite3.Row

try:
    db.execute("BEGIN")

    integrity = db.execute(
        "PRAGMA integrity_check"
    ).fetchone()[0]

    if integrity != "ok":
        raise RuntimeError("SQLite integrity check failed")

    data = {}

    for table in [
        "devices",
        "services",
        "incidents",
        "alerts"
    ]:
        rows = db.execute(
            f"SELECT * FROM {table} ORDER BY id"
        ).fetchall()

        data[table] = [dict(row) for row in rows]

        print(f"{table}: {len(rows)}")

    target.write_text(
        json.dumps(data, indent=2),
        encoding="utf-8"
    )

    print("SQLITE EXPORT PASSED")

finally:
    db.close()