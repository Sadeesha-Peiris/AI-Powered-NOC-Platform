const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const path = require('node:path');
const { Pool } = require('pg');

require('dotenv').config({
    path: path.join(__dirname, '.env')
});

const {
    createStatusRouter
} = require('./status-routes');

const {
    createLiveStatusRouter
} = require('./live-status-routes');

const {
    createCollectorHealthRouter
} = require('./collector-health-routes');

test('Live monitoring regression tests', async t => {

    const pool = new Pool({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 5432),
        database: 'noc_platform_test',
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD
    });

    const tenantId = 91301;
    const collectorId = 'live-test-collector';

    let server;
    let safeDatabase = false;
    let deviceId;

    try {

        const database = await pool.query(
            'SELECT current_database() AS name'
        );

        assert.equal(
            database.rows[0].name,
            'noc_platform_test'
        );

        safeDatabase = true;

        await pool.query(`
            DELETE FROM collector_heartbeat
            WHERE tenant_id = $1
        `, [tenantId]);

        await pool.query(`
            DELETE FROM devices
            WHERE tenant_id = $1
        `, [tenantId]);

        const device = await pool.query(`
            INSERT INTO devices (
                tenant_id, collector_id,
                name, ip_address, device_type
            )
            VALUES ($1, $2, 'Live-Test-Router',
                '192.0.2.50', 'ROUTER')
            RETURNING id
        `, [tenantId, collectorId]);

        deviceId = device.rows[0].id;

        await pool.query(`
            INSERT INTO services (
                device_id, name, check_type
            )
            VALUES ($1, 'ICMP Ping', 'ICMP')
        `, [deviceId]);

        const app = express();

        app.use(express.json());

        app.use((req, res, next) => {

            if (req.get('X-Test-Collector') === 'valid') {
                req.collector = {
                    tenantId,
                    collectorId
                };
            }

            const userTenant = req.get('X-Test-Tenant');

            if (userTenant) {
                req.user = {
                    tenantId: Number(userTenant)
                };
            }

            next();
        });

        app.use('/collector', createStatusRouter(pool));
        app.use('/live', createLiveStatusRouter(pool));
        app.use('/collectors', createCollectorHealthRouter(pool));

        await new Promise(resolve => {
            server = app.listen(0, '127.0.0.1', resolve);
        });

        const base =
            `http://127.0.0.1:${server.address().port}`;

        async function request(
            method, route, body,
            authenticated = true,
            userTenant = tenantId
        ) {

            const headers = {
                'Content-Type': 'application/json'
            };

            if (authenticated) {
                headers['X-Test-Collector'] = 'valid';
                headers['X-Test-Tenant'] = String(userTenant);
            }

            const response = await fetch(base + route, {
                method,
                headers,
                body: body === undefined
                    ? undefined
                    : JSON.stringify(body)
            });

            return {
                status: response.status,
                body: await response.json()
            };
        }

        const initialTime = Date.now() - 2000;

        function snapshot(offset = 0) {

            const fields = {
                hostName: 'Live-Test-Router',
                hasBeenChecked: true,
                stateType: 'HARD',
                currentAttempt: 1,
                maxAttempts: 3,
                lastCheck: new Date(initialTime).toISOString(),
                nextCheck: new Date(initialTime + 60000).toISOString(),
                pluginOutput: 'Test monitoring result',
                latency: 0.01,
                executionTime: 0.02
            };

            return {
                schemaVersion: 1,
                collectorId,
                collectedAt: new Date(
                    initialTime + offset
                ).toISOString(),

                hosts: [{
                    ...fields,
                    status: 'UP'
                }],

                services: [{
                    ...fields,
                    serviceName: 'ICMP Ping',
                    status: 'OK'
                }]
            };
        }

        await t.test('Reject unauthenticated ingestion', async () => {

            const r = await request(
                'POST', '/collector/status',
                snapshot(), false
            );

            assert.equal(r.status, 401);
        });

        await t.test('Reject invalid snapshot', async () => {

            const r = await request(
                'POST', '/collector/status', {}
            );

            assert.equal(r.status, 400);
        });

        await t.test('Reject incorrect collector ID', async () => {

            const data = snapshot();
            data.collectorId = 'wrong-collector';

            const r = await request(
                'POST', '/collector/status', data
            );

            assert.equal(r.status, 400);
        });

        await t.test('Accept valid snapshot', async () => {

            const r = await request(
                'POST', '/collector/status', snapshot()
            );

            assert.equal(r.status, 200);
            assert.equal(r.body.success, true);
            assert.equal(r.body.matchedHosts, 1);
            assert.equal(r.body.matchedServices, 1);
        });

        await t.test('Ignore duplicate snapshot', async () => {

            const r = await request(
                'POST', '/collector/status', snapshot()
            );

            assert.equal(r.status, 200);
            assert.equal(r.body.ignored, true);
        });

        await t.test('Ignore older snapshot', async () => {

            const data = snapshot(-1000);
            data.hosts[0].status = 'DOWN';

            const r = await request(
                'POST', '/collector/status', data
            );

            assert.equal(r.body.ignored, true);

            const live = await request(
                'GET', '/live/devices'
            );

            assert.equal(live.body[0].status, 'UP');
        });

        await t.test('Reject invalid host status', async () => {

            const data = snapshot(100);
            data.hosts[0].status = 'INVALID';

            const r = await request(
                'POST', '/collector/status', data
            );

            assert.equal(r.status, 400);
        });

        await t.test('Retrieve live device status', async () => {

            const r = await request('GET', '/live/devices');

            assert.equal(r.status, 200);
            assert.equal(r.body.length, 1);
            assert.equal(r.body[0].status, 'UP');
            assert.equal(r.body[0].data_status, 'LIVE');
        });

        await t.test('Retrieve live service status', async () => {

            const r = await request(
                'GET', `/live/devices/${deviceId}/services`
            );

            assert.equal(r.status, 200);
            assert.equal(r.body.length, 1);
            assert.equal(r.body[0].status, 'OK');
        });

        await t.test('Verify dashboard summary', async () => {

            const r = await request('GET', '/live/summary');

            assert.equal(r.status, 200);
            assert.equal(r.body.devices.total, 1);
            assert.equal(r.body.devices.UP, 1);
            assert.equal(r.body.services.total, 1);
            assert.equal(r.body.services.OK, 1);
        });

        await t.test('Verify tenant isolation', async () => {

            const r = await request(
                'GET',
                `/live/devices/${deviceId}/services`,
                undefined,
                true,
                tenantId + 1
            );

            assert.equal(r.status, 404);
        });

        await t.test('Verify collector online', async () => {

            const r = await request('GET', '/collectors');

            assert.equal(r.status, 200);
            assert.equal(r.body[0].status, 'ONLINE');
        });

        await t.test('Verify collector offline and stale data', async () => {

            await pool.query(`
                UPDATE collector_heartbeat
                SET last_seen_at =
                    NOW() - INTERVAL '90 seconds'
                WHERE tenant_id = $1
                  AND collector_id = $2
            `, [tenantId, collectorId]);

            const health = await request(
                'GET', '/collectors'
            );

            assert.equal(health.body[0].status, 'OFFLINE');

            const live = await request(
                'GET', '/live/devices'
            );

            assert.equal(live.body[0].data_status, 'STALE');
            assert.equal(live.body[0].status, 'UP');

            const summary = await request(
                'GET', '/live/summary'
            );

            assert.equal(summary.body.devices.STALE, 1);
            assert.equal(summary.body.devices.UP, 0);
            assert.equal(summary.body.services.STALE, 1);
        });

        await t.test('Verify collector recovery', async () => {

            const r = await request(
                'POST', '/collector/status', snapshot(1000)
            );

            assert.equal(r.body.success, true);
            assert.equal(r.body.matchedHosts, 1);

            const health = await request(
                'GET', '/collectors'
            );

            assert.equal(health.body[0].status, 'ONLINE');

            const live = await request(
                'GET', '/live/devices'
            );

            assert.equal(live.body[0].data_status, 'LIVE');
        });

        await t.test('Verify no alerts created by snapshots', async () => {

            const result = await pool.query(`
                SELECT COUNT(*)::INTEGER AS count
                FROM alerts
                WHERE tenant_id = $1
            `, [tenantId]);

            assert.equal(result.rows[0].count, 0);
        });

    } finally {

        try {

            if (server) {
                await new Promise(resolve =>
                    server.close(resolve)
                );
            }

            if (safeDatabase) {

                await pool.query(`
                    DELETE FROM collector_heartbeat
                    WHERE tenant_id = $1
                `, [tenantId]);

                await pool.query(`
                    DELETE FROM devices
                    WHERE tenant_id = $1
                `, [tenantId]);
            }

        } finally {
            await pool.end();
        }
    }
});
