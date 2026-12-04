const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const path = require('node:path');
const { Pool } = require('pg');

require('dotenv').config({
    path: path.join(__dirname, '.env')
});

const {
    createSettingsRouter
} = require('./settings-routes');

test('Monitoring settings regression tests', async t => {

    const pool = new Pool({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 5432),
        database: 'noc_platform_test',
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD
    });

    let server;
    let safeDatabase = false;

    try {

        const db = await pool.query(
            'SELECT current_database() AS name'
        );

        assert.equal(
            db.rows[0].name,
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

        const device = await pool.query(`
            INSERT INTO devices (
                tenant_id, collector_id, name,
                ip_address, device_type
            )
            VALUES (
                1, 'test-collector', 'Settings-Test',
                '192.0.2.10', 'ROUTER'
            )
            RETURNING id
        `);

        const deviceId = device.rows[0].id;

        const service = await pool.query(`
            INSERT INTO services (
                device_id, name, check_type
            )
            VALUES ($1, 'ICMP Ping', 'ICMP')
            RETURNING id
        `, [deviceId]);

        const serviceId = service.rows[0].id;

        const app = express();

        app.use(express.json());

        app.use((req, res, next) => {
            req.user = {
                tenantId: Number(req.get('X-Test-Tenant'))
            };
            next();
        });

        app.use('/devices', createSettingsRouter(pool));

        await new Promise(resolve => {
            server = app.listen(0, '127.0.0.1', resolve);
        });

        const base =
            `http://127.0.0.1:${server.address().port}`;

        const deviceRoute =
            `/devices/${deviceId}/settings`;

        const serviceRoute =
            `/devices/${deviceId}/services/${serviceId}/settings`;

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

        const settings = {
            check_interval_seconds: 60,
            retry_interval_seconds: 30,
            max_check_attempts: 4
        };

        await t.test('Retrieve default settings', async () => {
            const r = await request('GET', deviceRoute);
            assert.equal(r.status, 200);
            assert.equal(r.body.max_check_attempts, 3);
        });

        await t.test('Update device settings', async () => {
            const r = await request(
                'PUT', deviceRoute, settings
            );
            assert.equal(r.status, 200);
            assert.equal(r.body.max_check_attempts, 4);
        });

        await t.test('Reject zero attempts', async () => {
            const r = await request('PUT', deviceRoute, {
                ...settings,
                max_check_attempts: 0
            });
            assert.equal(r.status, 400);
        });

        await t.test('Reject invalid check interval', async () => {
            const r = await request('PUT', deviceRoute, {
                ...settings,
                check_interval_seconds: 1
            });
            assert.equal(r.status, 400);
        });

        await t.test('Reject invalid retry interval', async () => {
            const r = await request('PUT', deviceRoute, {
                ...settings,
                retry_interval_seconds: -10
            });
            assert.equal(r.status, 400);
        });

        await t.test('Reject another tenant', async () => {
            const r = await request(
                'PUT', deviceRoute, settings, 2
            );
            assert.equal(r.status, 404);
        });

        await t.test('Verify service inheritance', async () => {
            const r = await request('GET', serviceRoute);
            assert.equal(r.status, 200);
            assert.equal(
                r.body.effective_max_check_attempts, 4
            );
        });

        await t.test('Apply service override', async () => {
            const r = await request('PUT', serviceRoute, {
                check_interval_seconds: 30,
                retry_interval_seconds: 15,
                max_check_attempts: 2
            });

            assert.equal(r.status, 200);
            assert.equal(r.body.max_check_attempts, 2);

            const effective = await request('GET', serviceRoute);
            assert.equal(
                effective.body.effective_max_check_attempts, 2
            );
        });

        await t.test('Restore service inheritance', async () => {
            const r = await request('PUT', serviceRoute, {
                check_interval_seconds: null,
                retry_interval_seconds: null,
                max_check_attempts: null
            });

            assert.equal(r.status, 200);

            const effective = await request(
                'GET', serviceRoute
            );

            assert.equal(
                effective.body.effective_max_check_attempts, 4
            );
        });

        await t.test('Reject unauthorized request', async () => {
            const r = await request(
                'GET', deviceRoute, undefined, 0
            );

            assert.equal(r.status, 401);
        });

    } finally {

        try {
            if (server) {
                await new Promise(resolve => server.close(resolve));
            }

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
            await pool.end();
        }
    }
});