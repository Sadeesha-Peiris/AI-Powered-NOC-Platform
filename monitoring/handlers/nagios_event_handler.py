import argparse
import hashlib
import json
import logging
import os
import socket
import sqlite3
import sys
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

DB = Path('/var/lib/noc-monitoring/events.db')
LOG = '/var/log/noc-monitoring/event_handler.log'
STATES = {'host': {'UP', 'DOWN', 'UNREACHABLE'},
          'service': {'OK', 'WARNING', 'CRITICAL', 'UNKNOWN'}}


def initialize(path):
    with closing(sqlite3.connect(path, timeout=5)) as db, db:
        db.executescript('''
        CREATE TABLE IF NOT EXISTS events (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            event_key TEXT NOT NULL UNIQUE,
            source TEXT NOT NULL,
            kind TEXT NOT NULL,
            host TEXT NOT NULL,
            service TEXT NOT NULL,
            address TEXT NOT NULL,
            previous_state TEXT,
            state TEXT NOT NULL,
            state_type TEXT NOT NULL,
            event_type TEXT NOT NULL,
            nagios_event_id INTEGER NOT NULL,
            check_time INTEGER NOT NULL,
            state_change_time INTEGER NOT NULL,
            captured_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS object_state (
            source TEXT NOT NULL,
            kind TEXT NOT NULL,
            host TEXT NOT NULL,
            service TEXT NOT NULL,
            state TEXT NOT NULL,
            check_time INTEGER NOT NULL,
            nagios_event_id INTEGER NOT NULL,
            PRIMARY KEY (source, kind, host, service)
        );
        ''')


def read_event(kind, env):
    prefix = 'HOST' if kind == 'host' else 'SERVICE'

    def macro(name):
        value = env.get('NAGIOS_' + name, '')
        if not value.strip() or len(value) > 1024:
            raise ValueError('Missing or invalid macro: ' + name)
        return value

    def number(name):
        try:
            value = int(macro(name))
        except ValueError:
            raise ValueError('Invalid numeric macro: ' + name) from None
        if not 0 <= value <= 2**63 - 1:
            raise ValueError('Invalid numeric macro: ' + name)
        return value

    state_type = macro(prefix + 'STATETYPE')
    if state_type == 'SOFT':
        return None
    if state_type != 'HARD':
        raise ValueError('Invalid state type')
    state = macro(prefix + 'STATE')
    if state not in STATES[kind]:
        raise ValueError('Invalid state')
    check_time = number('LAST' + prefix + 'CHECK')
    if check_time == 0:
        raise ValueError('Missing check timestamp')
    return dict(source=socket.gethostname(), kind=kind,
                host=macro('HOSTNAME'),
                service=macro('SERVICEDESC') if kind == 'service' else '',
                address=macro('HOSTADDRESS'), state=state,
                state_type=state_type,
                nagios_event_id=number(prefix + 'EVENTID'),
                check_time=check_time,
                state_change_time=number('LAST' + prefix + 'STATECHANGE'))


def capture(path, event):
    if event is None:
        return 'IGNORED_SOFT'
    e = event
    identity = tuple(e[k] for k in ('source', 'kind', 'host', 'service'))
    key = hashlib.sha256(json.dumps((*identity, e['nagios_event_id'],
        e['state_change_time'], e['state']), ensure_ascii=False,
        separators=(',', ':')).encode('utf-8')).hexdigest()
    healthy = 'UP' if e['kind'] == 'host' else 'OK'
    order = (e['check_time'], e['nagios_event_id'])
    with closing(sqlite3.connect(path.as_uri() + '?mode=rw',
                                 uri=True, timeout=5)) as db, db:
        db.execute('PRAGMA synchronous=FULL')
        db.execute('BEGIN IMMEDIATE')
        if db.execute('SELECT 1 FROM events WHERE event_key=?', (key,)).fetchone():
            return 'IGNORED_DUPLICATE'
        old = db.execute('''SELECT state, check_time, nagios_event_id
            FROM object_state WHERE source=? AND kind=? AND host=? AND service=?''',
            identity).fetchone()
        if old and order <= (old[1], old[2]):
            return 'IGNORED_STALE'
        previous = old[0] if old else None
        db.execute('''INSERT INTO object_state VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(source,kind,host,service) DO UPDATE SET
            state=excluded.state, check_time=excluded.check_time,
            nagios_event_id=excluded.nagios_event_id''',
            (*identity, e['state'], *order))
        if previous == e['state']:
            return 'IGNORED_UNCHANGED'
        if e['state'] == healthy:
            if previous is None:
                return 'BASELINE_HEALTHY'
            event_type = 'RECOVERY'
        elif previous is None or previous == healthy:
            event_type = 'PROBLEM'
        else:
            event_type = 'STATE_CHANGE'
        db.execute('''INSERT INTO events (event_key,source,kind,host,service,address,
            previous_state,state,state_type,event_type,nagios_event_id,check_time,
            state_change_time,captured_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)''',
            (key, *identity, e['address'], previous, e['state'], e['state_type'],
             event_type, e['nagios_event_id'], e['check_time'], e['state_change_time'],
             datetime.now(timezone.utc).isoformat()))
        return 'STORED_' + event_type


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=('init', 'host', 'service'))
    args = parser.parse_args()
    os.umask(0o077)
    try:
        logging.basicConfig(filename=LOG, level=logging.INFO,
                            format='%(asctime)s %(levelname)s %(message)s')
        if args.action == 'init':
            initialize(DB)
            result = 'DATABASE_READY'
        else:
            result = capture(DB, read_event(args.action, os.environ))
        logging.info('%s %s', args.action, result)
        print(result)
        return 0
    except (ValueError, OSError, sqlite3.Error) as exc:
        logging.error('Handler failed: %s', type(exc).__name__)
        print('Handler failed:', type(exc).__name__, str(exc), file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
