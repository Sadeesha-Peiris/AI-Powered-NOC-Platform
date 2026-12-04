const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { Pool } = require('pg');
const express = require('express');

require('dotenv').config({
    path: path.join(__dirname, '.env')
});

const { createDeviceRouter } = require('./routes.postgres');
const { ingestAlert } = require('../alerts/ingest.postgres');

const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    database: 'noc_platform_test',
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD
});

let server;
let base;
let deviceId;
let serviceId;
let incidentId;
let safeDatabase = false;

const start = Date.now();

function event(overrides = {}) {
    return {
        eventId: 'test-event-1',
        incidentId: 'test-source-1',
        collectorId: 'test-collector',
        deviceName: 'Test-Router',
        objectType: 'SERVICE',
        serviceName: 'ICMP Ping',
        eventType: 'PROBLEM',
        previousState: 'OK',
        currentState: 'CRITICAL',
        stateType: 'HARD',
        severity: 'CRITICAL',
        occurredAt: new Date(start).toISOString(),
        pluginOutput: 'Test failure',
        ...overrides
    };
}

const collector = {
    tenantId: 1,
    collectorId: 'test-collector'
};

async function request(method, route, body, tenant = 1) {
    const response = await fetch(base + route, {
        method,
        headers: {
            'Content-Type': 'application/json',
            'X-Test-Tenant': String(tenant)
        },
        body: body === undefined
            ? undefined
            : JSON.stringify(body)
    });

    return {
        status: response.status,
        body: await response.json()
    };
}

before(async () => {
    const result = await pool.query(
        'SELECT current_database() AS name'
    );

    assert.equal(
        result.rows[0].name,
        'noc_platform_test'
    );

    safeDatabase = true;

    await pool.query(`
        TRUNCATE
    service_live_status,
    device_live_status,
    collector_heartbeat,
    alerts,
    incidents,
    services,
    devices
RESTART IDENTITY
    `);

    const app = express();
    app.use(express.json());

    app.use((req, res, next) => {
        req.user = {
            tenantId: Number(req.get('X-Test-Tenant'))
        };
        next();
    });

    app.use('/devices', createDeviceRouter(pool));

    await new Promise(resolve => {
        server = app.listen(0, '127.0.0.1', resolve);
    });

    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    try {
        if (safeDatabase) {
            await pool.query(`
                TRUNCATE
    service_live_status,
    device_live_status,
    collector_heartbeat,
    alerts,
    incidents,
    services,
    devices
RESTART IDENTITY
            `);
        }
    } finally {
        if (server) {
            await new Promise(resolve => server.close(resolve));
        }
        await pool.end();
    }
});

test('PostgreSQL regression suite', async t => {

    await t.test('Empty device inventory', async () => {
        const r = await request('GET', '/devices');
        assert.equal(r.status, 200);
        assert.deepEqual(r.body, []);
    });

    const device = {
        name: 'Test-Router',
        ip_address: '192.0.2.10',
        device_type: 'ROUTER',
        collector_id: 'test-collector'
    };

    await t.test('Create device', async () => {
        const r = await request('POST', '/devices', device);
        assert.equal(r.status, 201);
        deviceId = r.body.id;
    });

    await t.test('Retrieve device', async () => {
        const r = await request('GET', `/devices/${deviceId}`);
        assert.equal(r.status, 200);
        assert.equal(r.body.name, device.name);
    });

    await t.test('Reject duplicate device', async () => {
        const r = await request('POST', '/devices', device);
        assert.equal(r.status, 409);
    });

    await t.test('Reject invalid IP address', async () => {
        const r = await request('POST', '/devices', {
            ...device,
            ip_address: 'invalid'
        });
        assert.equal(r.status, 400);
    });

    await t.test('Update device', async () => {
        const r = await request('PUT', `/devices/${deviceId}`, {
            ...device,
            ip_address: '192.0.2.20'
        });
        assert.equal(r.status, 200);
        assert.equal(r.body.ip_address, '192.0.2.20');
    });

    await t.test('Tenant device isolation', async () => {
        const r = await request(
            'GET', `/devices/${deviceId}`, undefined, 2
        );
        assert.equal(r.status, 404);
    });

    await t.test('Create ICMP service', async () => {
        const r = await request(
            'POST',
            `/devices/${deviceId}/services`,
            { name: 'ICMP Ping', check_type: 'ICMP' }
        );
        assert.equal(r.status, 201);
        serviceId = r.body.id;
    });

    await t.test('Create SNMP service', async () => {
        const r = await request(
            'POST',
            `/devices/${deviceId}/services`,
            { name: 'SNMP Uptime', check_type: 'SNMP', port: 161 }
        );
        assert.equal(r.status, 201);
    });

    await t.test('Retrieve services', async () => {
        const r = await request(
            'GET', `/devices/${deviceId}/services`
        );
        assert.equal(r.status, 200);
        assert.equal(r.body.length, 2);
    });

    await t.test('Reject duplicate service', async () => {
        const r = await request(
            'POST',
            `/devices/${deviceId}/services`,
            { name: 'ICMP Ping', check_type: 'ICMP' }
        );
        assert.equal(r.status, 409);
    });

    await t.test('Reject invalid service port', async () => {
        const r = await request(
            'POST',
            `/devices/${deviceId}/services`,
            { name: 'Invalid', check_type: 'TCP', port: 70000 }
        );
        assert.equal(r.status, 400);
    });

    await t.test('Tenant service isolation', async () => {
        const r = await request(
            'GET',
            `/devices/${deviceId}/services`,
            undefined,
            2
        );
        assert.equal(r.status, 404);
    });

    await t.test('Reject SOFT event', async () => {
        await assert.rejects(
            ingestAlert(pool, event({
                stateType: 'SOFT'
            }), collector),
            { status: 400 }
        );
    });

    await t.test('Reject collector mismatch', async () => {
        await assert.rejects(
            ingestAlert(pool, event({
                collectorId: 'wrong'
            }), collector),
            { status: 403 }
        );
    });

    await t.test('Reject invalid timestamp', async () => {
        await assert.rejects(
            ingestAlert(pool, event({
                occurredAt: 'invalid'
            }), collector),
            { status: 400 }
        );
    });

    await t.test('Store PROBLEM event', async () => {
        const r = await ingestAlert(pool, event(), collector);
        assert.equal(r.duplicate, false);
        assert.equal(r.incidentStatus, 'OPEN');
        incidentId = r.incidentId;
    });

    await t.test('Prevent duplicate alert', async () => {
        const r = await ingestAlert(pool, event(), collector);
        assert.equal(r.duplicate, true);
        assert.equal(r.incidentId, incidentId);
    });

    await t.test('Update service status', async () => {
        const r = await pool.query(
            'SELECT status FROM services WHERE id = $1',
            [serviceId]
        );
        assert.equal(r.rows[0].status, 'CRITICAL');
    });

    await t.test('Group within 15 minutes', async () => {
        const r = await ingestAlert(pool, event({
            eventId: 'test-event-2',
            incidentId: 'test-source-2',
            serviceName: 'SNMP Uptime',
            occurredAt: new Date(
                start + 300000
            ).toISOString()
        }), collector);

        assert.equal(r.incidentId, incidentId);
    });

    await t.test('Partial recovery keeps incident open', async () => {
        const r = await ingestAlert(pool, event({
            eventId: 'test-event-3',
            eventType: 'RECOVERY',
            previousState: 'CRITICAL',
            currentState: 'OK',
            severity: 'INFO',
            occurredAt: new Date(
                start + 420000
            ).toISOString()
        }), collector);

        assert.equal(r.incidentStatus, 'OPEN');
    });

    await t.test('Complete recovery resolves incident', async () => {
        const r = await ingestAlert(pool, event({
            eventId: 'test-event-4',
            incidentId: 'test-source-2',
            serviceName: 'SNMP Uptime',
            eventType: 'RECOVERY',
            previousState: 'CRITICAL',
            currentState: 'OK',
            severity: 'INFO',
            occurredAt: new Date(
                start + 600000
            ).toISOString()
        }), collector);

        assert.equal(r.incidentStatus, 'RESOLVED');
    });

    await t.test('Verify unique alert count', async () => {
        const r = await pool.query(
            'SELECT COUNT(*)::integer AS count FROM alerts'
        );
        assert.equal(r.rows[0].count, 4);
    });

    await t.test('Protect device monitoring history', async () => {
        const r = await request(
            'DELETE', `/devices/${deviceId}`
        );
        assert.equal(r.status, 409);
    });
});