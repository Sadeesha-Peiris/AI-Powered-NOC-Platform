import sqlite3
import unittest
from pathlib import Path

SCHEMA = (
    Path(__file__).resolve().parents[1]
    / "database"
    / "monitoring-schema.sql"
)


class MonitoringSchemaTests(unittest.TestCase):

    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.executescript(
            SCHEMA.read_text(encoding="utf-8-sig")
        )

    def tearDown(self):
        self.db.close()

    def add_device(self):
        cursor = self.db.execute("""
            INSERT INTO devices
            (tenant_id, collector_id, name,
             ip_address, device_type)
            VALUES (1, 'test-collector', 'Test-Router',
                    '192.0.2.1', 'ROUTER')
        """)
        return cursor.lastrowid

    def test_tables_created(self):
        tables = self.db.execute("""
            SELECT name FROM sqlite_master
            WHERE type = 'table'
        """).fetchall()

        self.assertIn(("devices",), tables)
        self.assertIn(("services",), tables)

    def test_device_creation(self):
        device_id = self.add_device()

        result = self.db.execute("""
            SELECT status FROM devices WHERE id = ?
        """, (device_id,)).fetchone()

        self.assertEqual(result[0], "UNKNOWN")

    def test_service_creation(self):
        device_id = self.add_device()

        self.db.execute("""
            INSERT INTO services
            (device_id, name, check_type)
            VALUES (?, 'ICMP Ping', 'ICMP')
        """, (device_id,))

        count = self.db.execute(
            "SELECT COUNT(*) FROM services"
        ).fetchone()[0]

        self.assertEqual(count, 1)

    def test_invalid_device_type(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("""
                INSERT INTO devices
                (tenant_id, collector_id, name,
                 ip_address, device_type)
                VALUES (1, 'test', 'Invalid',
                        '192.0.2.2', 'INVALID')
            """)

    def test_duplicate_device(self):
        self.add_device()

        with self.assertRaises(sqlite3.IntegrityError):
            self.add_device()

    def test_orphan_service(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("""
                INSERT INTO services
                (device_id, name, check_type)
                VALUES (999, 'Ping', 'ICMP')
            """)

    def test_device_service_cascade(self):
        device_id = self.add_device()

        self.db.execute("""
            INSERT INTO services
            (device_id, name, check_type)
            VALUES (?, 'Ping', 'ICMP')
        """, (device_id,))

        self.db.execute(
            "DELETE FROM devices WHERE id = ?",
            (device_id,)
        )

        count = self.db.execute(
            "SELECT COUNT(*) FROM services"
        ).fetchone()[0]

        self.assertEqual(count, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)