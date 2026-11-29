"""Read-only, deterministic Phase 2 normalization of Nagios event history."""
import argparse
from collections import Counter
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
import logging
from pathlib import Path
import re
import sqlite3
import sys

DB = Path('/var/lib/noc-monitoring/events.db')
FIELDS = ('seq', 'event_key', 'source', 'kind', 'host', 'service', 'address',
          'previous_state', 'state', 'state_type', 'event_type', 'nagios_event_id',
          'check_time', 'state_change_time', 'captured_at')
HEALTHY = {'host': 'UP', 'service': 'OK'}
SEVERITY = {'UP': 'INFO', 'OK': 'INFO', 'WARNING': 'WARNING',
            'UNKNOWN': 'WARNING', 'DOWN': 'CRITICAL', 'UNREACHABLE': 'CRITICAL',
            'CRITICAL': 'CRITICAL'}
STATES = {'host': {'UP', 'DOWN', 'UNREACHABLE'},
          'service': {'OK', 'WARNING', 'UNKNOWN', 'CRITICAL'}}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def stable_id(prefix, *parts):
    encoded = json.dumps(parts, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    return prefix + '_' + hashlib.sha256(encoded).hexdigest()


def text_field(value):
    return isinstance(value, str) and 0 < len(value.strip()) <= 1024 and len(value) <= 1024


def utc_epoch(value):
    require(type(value) is int and value > 0, 'invalid epoch timestamp')
    return datetime.fromtimestamp(value, timezone.utc).isoformat().replace('+00:00', 'Z')


def utc_iso(value):
    require(isinstance(value, str), 'invalid captured_at')
    dt = datetime.fromisoformat(value.replace('Z', '+00:00'))
    require(dt.tzinfo is not None, 'captured_at lacks timezone')
    return dt.astimezone(timezone.utc).isoformat().replace('+00:00', 'Z')


def normalize(rows):
    """Replay committed rows in sequence order; never modify raw event history."""
    active = {}
    last = {}
    seen = set()
    prev_seq = 0
    for r in rows:
        seq = r['seq']
        require(type(seq) is int and seq > prev_seq, 'invalid sequence order')
        prev_seq = seq
        try:
            kind, state, previous = r['kind'], r['state'], r['previous_state']
            require(kind in STATES, 'invalid object kind')
            require(state in STATES[kind], 'invalid state')
            require(previous is None or previous in STATES[kind], 'invalid previous state')
            require(r['state_type'] == 'HARD', 'non-HARD event')
            require(all(text_field(r[k]) for k in ('source', 'host', 'address')), 'missing device identity')
            require(text_field(r['service']) if kind == 'service' else r['service'] == '', 'invalid service identity')
            raw_key = r['event_key']
            require(isinstance(raw_key, str) and re.fullmatch('[0-9a-f]{64}', raw_key) is not None, 'invalid event key')
            require(raw_key not in seen, 'duplicate event key')
            seen.add(raw_key)
            require(type(r['nagios_event_id']) is int and r['nagios_event_id'] >= 0, 'invalid Nagios event ID')
            identity = (r['source'], kind, r['host'], r['service'])
            require(identity not in last or previous == last[identity], 'previous state disagrees with history')
            healthy = HEALTHY[kind]
            event_type = r['event_type']
            event_id = 'evt_' + raw_key
            if event_type == 'PROBLEM':
                require(state != healthy and previous in (None, healthy) and identity not in active, 'invalid problem transition')
                incident_id = stable_id('inc', event_id)
                active[identity] = incident_id
            elif event_type == 'STATE_CHANGE':
                require(identity in active and previous not in (None, healthy, state) and state != healthy, 'invalid problem state change')
                incident_id = active[identity]
            elif event_type == 'RECOVERY':
                require(identity in active and previous not in (None, healthy) and state == healthy, 'unmatched recovery')
                incident_id = active.pop(identity)
            else:
                raise ValueError('invalid event type')
            last[identity] = state
            checked = utc_epoch(r['check_time'])
            changed = r['state_change_time']
            require(type(changed) is int and changed >= 0, 'invalid state-change timestamp')
            occurred = utc_epoch(changed) if changed else checked
            captured = utc_iso(r['captured_at'])
            yield {
                'schemaVersion': '1.0',
                'eventId': event_id,
                'incidentId': incident_id,
                'sourceSequence': seq,
                'source': 'nagios',
                'collectorId': r['source'],
                'deviceId': stable_id('dev', r['source'], r['host']),
                'deviceName': r['host'],
                'deviceAddress': r['address'],
                'objectType': kind.upper(),
                'serviceName': r['service'] if kind == 'service' else None,
                'eventType': event_type,
                'severity': SEVERITY[state],
                'previousState': previous,
                'currentState': state,
                'stateType': 'HARD',
                'incidentStatus': 'RESOLVED' if event_type == 'RECOVERY' else 'OPEN',
                'occurredAt': occurred,
                'timestampSource': 'state_change' if changed else 'check',
                'checkedAt': checked,
                'capturedAt': captured,
                'nagiosEventId': r['nagios_event_id'],
            }
        except (ValueError, TypeError, OverflowError, OSError) as exc:
            raise ValueError(f'event sequence {seq}: {exc}') from None


def load(path):
    with closing(sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True, timeout=5)) as db:
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA query_only=ON')
        return list(normalize(db.execute('SELECT ' + ', '.join(FIELDS) + ' FROM events ORDER BY seq')))


def verify(events):
    counts = Counter(e['eventType'] for e in events)
    groups = {}
    active = set()
    for e in events:
        identity = (e['collectorId'], e['objectType'], e['deviceName'], e['serviceName'])
        groups.setdefault(identity, Counter())[e['eventType']] += 1
        if e['eventType'] == 'PROBLEM':
            active.add(e['incidentId'])
        elif e['eventType'] == 'RECOVERY':
            active.remove(e['incidentId'])
    print('OBJECT | PROBLEM | STATE_CHANGE | RECOVERY')
    for (collector, kind, device, service), count in sorted(groups.items(), key=lambda item: str(item[0])):
        print(f'{collector}/{device}/{service or kind} | {count["PROBLEM"]} | {count["STATE_CHANGE"]} | {count["RECOVERY"]}')
    print('Normalized events:', len(events))
    print('Problem events:', counts['PROBLEM'])
    print('Recovery events:', counts['RECOVERY'])
    print('State changes:', counts['STATE_CHANGE'])
    print('Open incidents:', len(active))
    print('Unique event IDs:', len({e['eventId'] for e in events}))
    print('Unique incident IDs:', len({e['incidentId'] for e in events}))
    print('NORMALIZATION VERIFIED')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=('verify', 'jsonl'))
    parser.add_argument('--db', type=Path, default=DB)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format='%(levelname)s alert_normalizer %(message)s')
    try:
        events = load(args.db)
        logging.info('Validated %d events', len(events))
        if args.action == 'verify':
            verify(events)
        else:
            for e in events:
                print(json.dumps(e, ensure_ascii=False, allow_nan=False, separators=(',', ':')))
    except (ValueError, sqlite3.Error, OSError) as exc:
        logging.error('Normalization failed: %s', exc)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
