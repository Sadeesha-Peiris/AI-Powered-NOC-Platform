const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const express = require('express');
const { Pool } = require('pg');

require('dotenv').config({
    path: path.join(__dirname, '.env')
});

const { createDeviceRouter } = require('./routes.postgres');
const {
    createCollectorSettingsRouter
} = require('./collector-settings-routes');

test('Automatic provisioning regression tests', async t => {

    const pool = new Pool({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 5432),
        database: 'noc_platform_test',
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD
    });

    const tenantId = 91717;
    const collectorId = 'provisioning-test';

    let server;
    let base;
    let deviceId;
    let safeDatabase = false;

    const device = {
        name: 'Provisioning-Test',
        ip_address: '192.0.2.10',
        collector_id: collectorId,
        device_type: 'SERVER'
    };

    async function request(method, route, body) {

        const response = await fetch(base + route, {
            method,
            headers: {
                'Content-Type': 'application/json'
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

    try {

        const db = await pool.query(
            'SELECT current_database() AS name'
        );

        assert.equal(
            db.rows[0].name,
            'noc_platform_test'
        );

        safeDatabase = true;

        await pool.query(
            'DELETE FROM devices WHERE tenant_id = $1',
            [tenantId]
        );

        const app = express();

        app.use(express.json());

        app.use((req, res, next) => {
            req.user = { tenantId };
            req.collector = { tenantId, collectorId };
            next();
        });

        app.use('/devices', createDeviceRouter(pool));

        app.use(
            '/collector',
            createCollectorSettingsRouter(pool)
        );

        await new Promise(resolve => {
            server = app.listen(0, '127.0.0.1', resolve);
        });

        base = `http://127.0.0.1:${server.address().port}`;

        await t.test('Default external ownership', async () => {
            const r = await request('POST', '/devices', {
                ...device,
                name: 'External-Test'
            });

            assert.equal(r.status, 201);
            assert.equal(r.body.config_source, 'EXTERNAL');
        });

        await t.test('Create portal-managed device', async () => {
            const r = await request('POST', '/devices', {
                ...device,
                config_source: 'PORTAL'
            });

            assert.equal(r.status, 201);
            assert.equal(r.body.config_source, 'PORTAL');

            deviceId = r.body.id;
        });

        await t.test('Reject unsafe device name', async () => {
            const r = await request('POST', '/devices', {
                ...device,
                name: 'Invalid\nHost',
                config_source: 'PORTAL'
            });

            assert.equal(r.status, 400);
        });

        await t.test('Reject unsupported SNMP provisioning', async () => {
            const r = await request(
                'POST', `/devices/${deviceId}/services`, {
                    name: 'SNMP',
                    check_type: 'SNMP',
                    port: 161
                }
            );

            assert.equal(r.status, 400);
        });

        await t.test('Reject TCP without port', async () => {
            const r = await request(
                'POST', `/devices/${deviceId}/services`, {
                    name: 'TCP',
                    check_type: 'TCP'
                }
            );

            assert.equal(r.status, 400);
        });

        await t.test('Create managed HTTP service', async () => {
            const r = await request(
                'POST', `/devices/${deviceId}/services`, {
                    name: 'HTTP',
                    check_type: 'HTTP',
                    port: 80
                }
            );

            assert.equal(r.status, 201);
            assert.equal(r.body.config_source, 'PORTAL');
        });

        await t.test('Prevent ownership changes', async () => {
            const r = await request(
                'PUT', `/devices/${deviceId}`, {
                    ...device,
                    config_source: 'EXTERNAL'
                }
            );

            assert.equal(r.status, 400);
        });

        await t.test('Export provisioning settings', async () => {
            const r = await request(
                'GET', '/collector/settings'
            );

            assert.equal(r.status, 200);

            const host = r.body.devices.find(
                d => d.id === deviceId
            );

            const service = r.body.services.find(
                s => s.host_name === device.name
            );

            assert.equal(host.config_source, 'PORTAL');
            assert.equal(service.config_source, 'PORTAL');
            assert.equal(service.port, 80);
        });

        await t.test('Remove device from configuration export', async () => {
            const r = await request(
                'DELETE', `/devices/${deviceId}`
            );

            assert.equal(r.status, 200);

            const settings = await request(
                'GET', '/collector/settings'
            );

            assert.equal(settings.body.devices.some(
                d => d.id === deviceId
            ), false);

            assert.equal(settings.body.services.some(
                s => s.host_name === device.name
            ), false);
        });

    } finally {

        if (safeDatabase) {
            await pool.query(
                'DELETE FROM devices WHERE tenant_id = $1',
                [tenantId]
            );

            await pool.query(
                'DELETE FROM onboarding_exclusions WHERE tenant_id = $1',
                [tenantId]
            );
        }

        if (server) {
            await new Promise(resolve => server.close(resolve));
        }

        await pool.end();
    }
});