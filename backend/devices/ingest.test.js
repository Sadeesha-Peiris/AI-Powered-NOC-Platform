const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createDatabase } = require('./database');
const { ingestAlert } = require('../alerts/ingest');

const collector = {
    tenantId: 1,
    collectorId: 'test-collector'
};

function setup(t) {

    const db = createDatabase();

    t.after(() => db.close());

    const result = db.prepare(`
        INSERT INTO devices
        (
            tenant_id, collector_id, name,
            ip_address, device_type
        )
        VALUES (1, 'test-collector',
                'Test-Router', '192.0.2.1', 'ROUTER')
    `).run();

    const deviceId = result.lastInsertRowid;

    const addService = db.prepare(`
        INSERT INTO services
        (device_id, name, check_type)
        VALUES (?, ?, ?)
    `);

    addService.run(deviceId, 'ICMP Ping', 'ICMP');
    addService.run(deviceId, 'SNMP Uptime', 'SNMP');

    return db;
}

function event(overrides = {}) {

    return {
        schemaVersion: '1.0',
        eventId: 'event-001',
        incidentId: 'source-001',
        collectorId: 'test-collector',
        deviceName: 'Test-Router',
        objectType: 'SERVICE',
        serviceName: 'ICMP Ping',
        eventType: 'PROBLEM',
        previousState: 'OK',
        currentState: 'CRITICAL',
        stateType: 'HARD',
        severity: 'CRITICAL',
        occurredAt: '2026-12-02T10:00:00Z',
        pluginOutput: 'Test connection failed',
        ...overrides
    };
}

test('01 - Store normalized problem alert', t => {

    const db = setup(t);
    const result = ingestAlert(db, event(), collector);

    assert.equal(result.duplicate, false);
    assert.equal(result.incidentStatus, 'OPEN');
    assert.equal(result.activeProblems, 1);
});

test('02 - Prevent duplicate event storage', t => {

    const db = setup(t);

    ingestAlert(db, event(), collector);

    const result = ingestAlert(db, event(), collector);

    assert.equal(result.duplicate, true);

    const count = db.prepare(
        'SELECT COUNT(*) AS count FROM alerts'
    ).get();

    assert.equal(count.count, 1);
});

test('03 - Update service status', t => {

    const db = setup(t);

    ingestAlert(db, event(), collector);

    const service = db.prepare(`
        SELECT status FROM services
        WHERE name = 'ICMP Ping'
    `).get();

    assert.equal(service.status, 'CRITICAL');
});

test('04 - Group problems within 15 minutes', t => {

    const db = setup(t);

    const first = ingestAlert(db, event(), collector);

    const second = ingestAlert(db, event({
        eventId: 'event-002',
        incidentId: 'source-002',
        serviceName: 'SNMP Uptime',
        occurredAt: '2026-12-02T10:05:00Z'
    }), collector);

    assert.equal(first.incidentId, second.incidentId);
    assert.equal(second.activeProblems, 2);
});

test('05 - Separate failures outside grouping window', t => {

    const db = setup(t);

    const first = ingestAlert(db, event(), collector);

    const second = ingestAlert(db, event({
        eventId: 'event-002',
        incidentId: 'source-002',
        serviceName: 'SNMP Uptime',
        occurredAt: '2026-12-02T10:20:00Z'
    }), collector);

    assert.notEqual(first.incidentId, second.incidentId);
});

test('06 - Recovery resolves single-problem incident', t => {

    const db = setup(t);

    ingestAlert(db, event(), collector);

    const result = ingestAlert(db, event({
        eventId: 'event-002',
        eventType: 'RECOVERY',
        previousState: 'CRITICAL',
        currentState: 'OK',
        severity: 'INFO',
        occurredAt: '2026-12-02T10:10:00Z'
    }), collector);

    assert.equal(result.incidentStatus, 'RESOLVED');
    assert.equal(result.activeProblems, 0);
});

test('07 - Partial recovery keeps incident open', t => {

    const db = setup(t);

    ingestAlert(db, event(), collector);

    ingestAlert(db, event({
        eventId: 'event-002',
        incidentId: 'source-002',
        serviceName: 'SNMP Uptime',
        occurredAt: '2026-12-02T10:05:00Z'
    }), collector);

    const result = ingestAlert(db, event({
        eventId: 'event-003',
        eventType: 'RECOVERY',
        currentState: 'OK',
        severity: 'INFO',
        occurredAt: '2026-12-02T10:10:00Z'
    }), collector);

    assert.equal(result.incidentStatus, 'OPEN');
    assert.equal(result.activeProblems, 1);
});

test('08 - All problems recovered resolves incident', t => {

    const db = setup(t);

    ingestAlert(db, event(), collector);

    ingestAlert(db, event({
        eventId: 'event-002',
        incidentId: 'source-002',
        serviceName: 'SNMP Uptime',
        occurredAt: '2026-12-02T10:05:00Z'
    }), collector);

    ingestAlert(db, event({
        eventId: 'event-003',
        eventType: 'RECOVERY',
        currentState: 'OK',
        severity: 'INFO',
        occurredAt: '2026-12-02T10:10:00Z'
    }), collector);

    const result = ingestAlert(db, event({
        eventId: 'event-004',
        incidentId: 'source-002',
        serviceName: 'SNMP Uptime',
        eventType: 'RECOVERY',
        currentState: 'OK',
        severity: 'INFO',
        occurredAt: '2026-12-02T10:12:00Z'
    }), collector);

    assert.equal(result.incidentStatus, 'RESOLVED');
    assert.equal(result.activeProblems, 0);
});

test('09 - Reject SOFT event', t => {

    const db = setup(t);

    assert.throws(() => {
        ingestAlert(db, event({
            stateType: 'SOFT'
        }), collector);
    }, /Only HARD events/);
});

test('10 - Reject unknown device', t => {

    const db = setup(t);

    assert.throws(() => {
        ingestAlert(db, event({
            deviceName: 'Unknown-Device'
        }), collector);
    }, /not registered/);
});

test('11 - Reject recovery without problem', t => {

    const db = setup(t);

    assert.throws(() => {
        ingestAlert(db, event({
            eventType: 'RECOVERY',
            currentState: 'OK',
            severity: 'INFO'
        }), collector);
    }, /Matching active problem/);
});

test('12 - Reject collector mismatch', t => {

    const db = setup(t);

    assert.throws(() => {
        ingestAlert(db, event({
            collectorId: 'unknown-collector'
        }), collector);
    }, /Collector mismatch/);
});

test('13 - Enforce tenant isolation', t => {

    const db = setup(t);

    assert.throws(() => {
        ingestAlert(db, event(), {
            ...collector,
            tenantId: 2
        });
    }, /not registered/);
});

test('14 - Reject invalid timestamp', t => {

    const db = setup(t);

    assert.throws(() => {
        ingestAlert(db, event({
            occurredAt: 'invalid-date'
        }), collector);
    }, /Invalid event timestamp/);
});

test('15 - Reject out-of-order events', t => {

    const db = setup(t);

    ingestAlert(db, event(), collector);

    assert.throws(() => {
        ingestAlert(db, event({
            eventId: 'event-002',
            eventType: 'RECOVERY',
            currentState: 'OK',
            severity: 'INFO',
            occurredAt: '2026-12-02T09:50:00Z'
        }), collector);
    }, /Out-of-order event/);
});

test('16 - Update host status', t => {

    const db = setup(t);

    ingestAlert(db, event({
        objectType: 'HOST',
        serviceName: null,
        previousState: 'UP',
        currentState: 'DOWN'
    }), collector);

    const device = db.prepare(
        'SELECT status FROM devices'
    ).get();

    assert.equal(device.status, 'DOWN');
});

test('17 - Roll back rejected event', t => {

    const db = setup(t);

    assert.throws(() => {
        ingestAlert(db, event({
            serviceName: 'Unknown-Service'
        }), collector);
    });

    const alerts = db.prepare(
        'SELECT COUNT(*) AS count FROM alerts'
    ).get();

    const incidents = db.prepare(
        'SELECT COUNT(*) AS count FROM incidents'
    ).get();

    assert.equal(alerts.count, 0);
    assert.equal(incidents.count, 0);
});