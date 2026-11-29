import sqlite3
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'handlers'))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from nagios_event_handler import capture, initialize, read_event


class HandlerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = Path(self.tmp.name) / 'test.db'
        initialize(self.db)

    def event(self, state='CRITICAL', n=1, kind='service', state_type='HARD'):
        prefix = 'HOST' if kind == 'host' else 'SERVICE'
        t = 1700000000 + n
        return read_event(kind, {
            'NAGIOS_HOSTNAME': 'test-router', 'NAGIOS_HOSTADDRESS': '192.0.2.1',
            'NAGIOS_SERVICEDESC': 'Test Ping', 'NAGIOS_' + prefix + 'STATE': state,
            'NAGIOS_' + prefix + 'STATETYPE': state_type,
            'NAGIOS_' + prefix + 'EVENTID': str(n),
            'NAGIOS_LAST' + prefix + 'CHECK': str(t),
            'NAGIOS_LAST' + prefix + 'STATECHANGE': str(t)})

    def put(self, *args, **kwargs):
        return capture(self.db, self.event(*args, **kwargs))

    def rows(self):
        with closing(sqlite3.connect(self.db)) as db:
            return db.execute('SELECT event_type,state FROM events ORDER BY seq').fetchall()

    def test_soft(self):
        self.assertEqual(self.put(state_type='SOFT'), 'IGNORED_SOFT')
        self.assertEqual(self.put('OK', 2, state_type='SOFT'), 'IGNORED_SOFT')
        self.assertEqual(self.rows(), [])

    def test_initial_healthy(self):
        self.assertEqual(self.put('OK'), 'BASELINE_HEALTHY')
        self.assertEqual(self.rows(), [])

    def test_hard_problem_and_recovery(self):
        self.assertEqual(self.put(), 'STORED_PROBLEM')
        self.assertEqual(self.put('OK', 2), 'STORED_RECOVERY')
        self.assertEqual(self.rows(), [('PROBLEM','CRITICAL'), ('RECOVERY','OK')])

    def test_duplicate_and_unchanged(self):
        self.put()
        self.assertEqual(self.put(), 'IGNORED_DUPLICATE')
        self.assertEqual(self.put(n=2), 'IGNORED_UNCHANGED')
        self.assertEqual(len(self.rows()), 1)

    def test_repeated_failure_after_recovery(self):
        self.put(); self.put('OK', 2); self.put(n=3)
        self.assertEqual(self.rows()[-1], ('PROBLEM','CRITICAL'))
        self.assertEqual(len(self.rows()), 3)

    def test_severity_changes(self):
        self.put('WARNING'); self.put('CRITICAL', 2); self.put('UNKNOWN', 3)
        self.assertEqual(self.rows()[-2:], [('STATE_CHANGE','CRITICAL'), ('STATE_CHANGE','UNKNOWN')])

    def test_host(self):
        self.put('DOWN', 1, 'host'); self.put('UNREACHABLE', 2, 'host'); self.put('UP', 3, 'host')
        self.assertEqual(self.rows(), [('PROBLEM','DOWN'), ('STATE_CHANGE','UNREACHABLE'), ('RECOVERY','UP')])

    def test_invalid(self):
        with self.assertRaises(ValueError): self.put('BOGUS')
        with self.assertRaises(ValueError): read_event('service', {})
        self.assertEqual(self.rows(), [])

    def test_stale(self):
        self.put('WARNING', 2)
        self.assertEqual(self.put('OK', 1), 'IGNORED_STALE')
        self.assertEqual(self.rows(), [('PROBLEM','WARNING')])

    def test_concurrent_duplicates(self):
        e = self.event()
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda _: capture(self.db, e), range(16)))
        self.assertEqual(results.count('STORED_PROBLEM'), 1)
        self.assertEqual(results.count('IGNORED_DUPLICATE'), 15)
        self.assertEqual(len(self.rows()), 1)

    def test_distinct_objects(self):
        e = self.event()
        capture(self.db, e)
        capture(self.db, dict(e, service='SNMP Uptime'))
        capture(self.db, dict(e, host='other-router'))
        self.assertEqual(len(self.rows()), 3)

    def test_atomic_failure(self):
        with closing(sqlite3.connect(self.db)) as db, db:
            db.execute("CREATE TRIGGER reject_event BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT, 'test failure'); END")
        with self.assertRaises(sqlite3.Error):
            self.put()
        with closing(sqlite3.connect(self.db)) as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM object_state').fetchone()[0], 0)
        self.assertEqual(self.rows(), [])

    def test_persistence(self):
        self.put(); initialize(self.db)
        self.assertEqual(self.put(), 'IGNORED_DUPLICATE')
        self.assertEqual(self.put('OK', 2), 'STORED_RECOVERY')


if __name__ == '__main__':
    unittest.main(verbosity=2)
