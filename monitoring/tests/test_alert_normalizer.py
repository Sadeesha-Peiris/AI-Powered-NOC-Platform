import contextlib
import io
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "handlers"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from alert_normalizer import normalize, load, verify, utc_iso


def row(seq, state='CRITICAL', prev=None, event='PROBLEM', **kw):
    r = dict(seq=seq, event_key=f'{seq:064x}', source='nocserver', kind='service',
             host='Cisco-C1121X', service='ICMP Ping', address='192.168.50.1',
             previous_state=prev, state=state, state_type='HARD', event_type=event,
             nagios_event_id=seq, check_time=1795022581+seq,
             state_change_time=1795022581+seq, captured_at='2026-11-18T17:23:01+00:00')
    r.update(kw)
    return r


class TestNormalizer(unittest.TestCase):
    def test_problem(self):
        e, = normalize([row(1)])
        self.assertEqual((e['severity'], e['source'], e['objectType'], e['incidentStatus']), ('CRITICAL', 'nagios', 'SERVICE', 'OPEN'))
    def test_recovery(self):
        a,b = normalize([row(1), row(2, 'OK', 'CRITICAL', 'RECOVERY')])
        self.assertEqual(a['incidentId'], b['incidentId'])
        self.assertNotEqual(a['eventId'], b['eventId'])
        self.assertEqual((b['severity'], b['incidentStatus']), ('INFO','RESOLVED'))
    def test_state_change(self):
        a,b,c = normalize([row(1, 'WARNING'), row(2, 'CRITICAL','WARNING','STATE_CHANGE'),row(3,'OK','CRITICAL','RECOVERY')])
        self.assertEqual(len({a['incidentId'], b['incidentId'], c['incidentId']}), 1)
        self.assertEqual(a['severity'], 'WARNING')
    def test_new_incident(self):
        a,b,c = normalize([row(1),row(2,'OK','CRITICAL','RECOVERY'),row(3,'CRITICAL','OK')])
        self.assertNotEqual(a['incidentId'],c['incidentId'])
    def test_host(self):
        a,b = normalize([row(1,'DOWN',kind='host',service=''),row(2,'UP','DOWN','RECOVERY',kind='host',service='')])
        self.assertIsNone(a['serviceName'])
        self.assertEqual(a['incidentId'],b['incidentId'])
    def test_independence(self):
        a,b,c = normalize([row(1),row(2,service='SNMP Uptime'),row(3,source='collector2')])
        self.assertEqual(a['deviceId'],b['deviceId'])
        self.assertNotEqual(a['deviceId'],c['deviceId'])
        self.assertEqual(len({a['incidentId'], b['incidentId'], c['incidentId']}),3)
    def test_deterministic(self):
        self.assertEqual(list(normalize([row(1)])),list(normalize([row(1)])))
    def test_soft_invalid(self):
        with self.assertRaises(ValueError): list(normalize([row(1,state_type='SOFT')]))
    def test_orphan_recovery(self):
        with self.assertRaises(ValueError): list(normalize([row(1,'OK','CRITICAL','RECOVERY')]))
    def test_duplicate_key(self):
        with self.assertRaises(ValueError): list(normalize([row(1),row(2,event_key=f'{1:064x}')]))
    def test_bad_transition(self):
        with self.assertRaises(ValueError): list(normalize([row(1),row(2,'OK','WARNING','RECOVERY')]))
    def test_utc(self):
        self.assertEqual(utc_iso('2026-11-18T22:53:01+05:30'),'2026-11-18T17:23:01Z')
        e, = normalize([row(1,state_change_time=0)])
        self.assertEqual(e['timestampSource'],'check')
        self.assertEqual(e['occurredAt'],e['checkedAt'])
    def test_invalid_values(self):
        for kwargs in ({'state':'UP'}, {'event_key':'wrong'}, {'check_time':0}, {'captured_at':'2026-11-18T17:23:01'}, {'address':''}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError): list(normalize([row(1,**kwargs)]))
    def test_database_read_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'events.db'
            r = row(1)
            with contextlib.closing(sqlite3.connect(path)) as db, db:
                db.execute('CREATE TABLE events (' + ','.join(k for k in r) + ')')
                db.execute('INSERT INTO events VALUES ('+','.join('?' for _ in r)+')', tuple(r.values()))
            before = path.read_bytes()
            e = load(path)
            self.assertEqual(len(e),1)
            self.assertEqual(path.read_bytes(),before)
            with contextlib.redirect_stdout(io.StringIO()) as out: verify(e)
            self.assertIn('Open incidents: 1',out.getvalue())
    def test_empty(self):
        self.assertEqual(list(normalize([])), [])

if __name__ == '__main__': unittest.main(verbosity=2)
