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
    createDeviceRouter
} = require('./routes.postgres');

test('Automatic onboarding integration tests', async t => {

    const pool = new Pool({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 5432),
        database: 'noc_platform_test',
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD
    });

    const tenantId = 91401;
    const collectorId = 'onboarding-test';
    const hostName = 'Onboarding-Router';
    const serviceName = 'ICMP Ping';

    let server;
    let safeDatabase = false;
    let deviceId;
    let serviceId;

    let time = Date.now() - 10000;

    async function cleanup() {

        for (const table of [
            'onboarding_exclusions',
            'collector_heartbeat',
            'devices'
        ]) {
            await pool.query(`
                DELETE FROM ${table}
                WHERE tenant_id IN ($1, $2)
            `, [tenantId, tenantId + 1]);
        }
    }

    try {

        const database = await pool.query(
            'SELECT current_database() AS name'
        );

        assert.equal(
            database.rows[0].name,
            'noc_platform_test'
        );

        safeDatabase = true;

        await cleanup();

        const app = express();

        app.use(express.json());

        app.use((req, res, next) => {

            const tenant = Number(
                req.get('X-Test-Tenant') || tenantId
            );

            req.user = {
                tenantId: tenant,
                role: 'ENGINEER'
            };

            req.collector = {
                tenantId: tenant,
                collectorId:
                    req.get('X-Test-Collector') ||
                    collectorId
            };

            next();
        });

        app.use('/collector', createStatusRouter(pool));
        app.use('/devices', createDeviceRouter(pool));

        await new Promise(resolve => {
            server = app.listen(0, '127.0.0.1', resolve);
        });

        const base =
            `http://127.0.0.1:${server.address().port}`;

        async function request(
            method, route, body,
            tenant = tenantId,
            collector = collectorId
        ) {

            const response = await fetch(base + route, {
                method,
                headers: {
                    'Content-Type': 'application/json',
                    'X-Test-Tenant': String(tenant),
                    'X-Test-Collector': collector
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

        function snapshot(
            host = hostName,
            service = serviceName
        ) {

            time += 100;

            const fields = {
                hostName: host,
                hasBeenChecked: true,
                stateType: 'HARD',
                currentAttempt: 1,
                maxAttempts: 4,
                lastCheck: new Date(time).toISOString(),
                nextCheck: new Date(
                    time + 60000
                ).toISOString(),
                pluginOutput: 'Test monitoring result',
                latency: 0.01,
                executionTime: 0.02
            };

            return {
                schemaVersion: 1,
                collectorId,
                collectedAt: new Date(time).toISOString(),

                hosts: [{
                    ...fields,
                    status: 'UP'
                }],

                services: [{
                    ...fields,
                    serviceName: service,
                    status: 'OK'
                }],

                metadata: {
                    hosts: [{
                        hostName: host,
                        ipAddress: '192.0.2.80',
                        deviceType: 'ROUTER',
                        checkIntervalSeconds: 60,
                        retryIntervalSeconds: 30,
                        maxCheckAttempts: 4
                    }],

                    services: [{
                        hostName: host,
                        serviceName: service,
                        checkType: 'ICMP',
                        port: null,
                        checkIntervalSeconds: 300,
                        retryIntervalSeconds: 60,
                        maxCheckAttempts: 4
                    }]
                }
            };
        }

        async function send(data) {

            return request(
                'POST',
                '/collector/status',
                data
            );
        }

        async function inventory() {

            const r = await request('GET', '/devices');

            assert.equal(r.status, 200);

            return r.body;
        }

        await t.test('Automatically register device', async () => {

            const data = snapshot();

            data.services = [];
            data.metadata.services = [];

            const r = await send(data);

            assert.equal(r.status, 200);
            assert.equal(r.body.createdDevices, 1);
            assert.equal(r.body.matchedHosts, 1);

            const devices = await inventory();

            assert.equal(devices.length, 1);

            deviceId = devices[0].id;
        });

        await t.test('Automatically register service', async () => {

            const r = await send(snapshot());

            assert.equal(r.status, 200);
            assert.equal(r.body.createdDevices, 0);
            assert.equal(r.body.createdServices, 1);
            assert.equal(r.body.matchedServices, 1);

            const result = await pool.query(`
                SELECT id FROM services
                WHERE device_id = $1
            `, [deviceId]);

            serviceId = result.rows[0].id;
        });

        await t.test('Prevent duplicate registration', async () => {

            const r = await send(snapshot());

            assert.equal(r.status, 200);
            assert.equal(r.body.createdDevices, 0);
            assert.equal(r.body.createdServices, 0);
            assert.equal((await inventory()).length, 1);
        });

        await t.test('Preserve existing device information', async () => {

            const data = snapshot();

            data.metadata.hosts[0].ipAddress =
                '192.0.2.99';

            data.metadata.hosts[0].deviceType = 'OTHER';

            const r = await send(data);

            assert.equal(r.status, 200);

            const devices = await inventory();

            assert.equal(
                devices[0].ip_address,
                '192.0.2.80'
            );

            assert.equal(
                devices[0].device_type,
                'ROUTER'
            );
        });

        await t.test('Preserve existing settings', async () => {

            const data = snapshot();

            data.metadata.hosts[0].checkIntervalSeconds = 900;
            data.metadata.services[0].checkIntervalSeconds = 900;

            const r = await send(data);

            assert.equal(r.status, 200);

            const devices = await inventory();

            assert.equal(
                devices[0].check_interval_seconds,
                60
            );

            const result = await pool.query(`
                SELECT check_interval_seconds
                FROM services
                WHERE id = $1
            `, [serviceId]);

            assert.equal(
                result.rows[0].check_interval_seconds,
                300
            );
        });

        await t.test('Preserve discovered intervals', async () => {

            const result = await pool.query(`
                SELECT
                    check_interval_seconds,
                    retry_interval_seconds,
                    max_check_attempts
                FROM services
                WHERE id = $1
            `, [serviceId]);

            assert.deepEqual(result.rows[0], {
                check_interval_seconds: 300,
                retry_interval_seconds: 60,
                max_check_attempts: 4
            });
        });

        await t.test('Skip invalid device metadata', async () => {

            const data = snapshot('Invalid-Router');

            data.metadata.hosts[0].ipAddress = 'invalid';

            const r = await send(data);

            assert.equal(r.status, 200);
            assert.equal(r.body.createdDevices, 0);
            assert.equal(r.body.createdServices, 0);
            assert.equal(r.body.unmatchedHosts.length, 1);
        });

        await t.test('Skip invalid service metadata', async () => {

            const data = snapshot(
                hostName,
                'Invalid-Service'
            );

            data.metadata.services[0].checkType = 'INVALID';

            const r = await send(data);

            assert.equal(r.status, 200);
            assert.equal(r.body.createdServices, 0);
            assert.equal(r.body.unmatchedServices.length, 1);
        });

        await t.test('Block excluded device', async () => {

            await pool.query(`
                INSERT INTO onboarding_exclusions
                (tenant_id, collector_id,
                 host_name, service_name)
                VALUES ($1, $2, 'Blocked-Router', '')
            `, [tenantId, collectorId]);

            const r = await send(
                snapshot('Blocked-Router')
            );

            assert.equal(r.status, 200);
            assert.equal(r.body.createdDevices, 0);
            assert.equal(r.body.createdServices, 0);
        });

        await t.test('Block excluded service', async () => {

            await pool.query(`
                INSERT INTO onboarding_exclusions
                (tenant_id, collector_id,
                 host_name, service_name)
                VALUES ($1, $2, $3, 'Blocked-Service')
            `, [tenantId, collectorId, hostName]);

            const r = await send(
                snapshot(hostName, 'Blocked-Service')
            );

            assert.equal(r.status, 200);
            assert.equal(r.body.createdServices, 0);
            assert.equal(r.body.unmatchedServices.length, 1);
        });

        await t.test('Tenant and collector isolation', async () => {

            const data = snapshot('Blocked-Router');

            const r = await request(
                'POST',
                '/collector/status',
                data,
                tenantId + 1
            );

            assert.equal(r.status, 200);
            assert.equal(r.body.createdDevices, 1);
            assert.equal(r.body.createdServices, 1);

            const other = snapshot('Blocked-Router');

            other.collectorId = 'other-collector';

            const second = await request(
                'POST',
                '/collector/status',
                other,
                tenantId,
                'other-collector'
            );

            assert.equal(second.status, 200);
            assert.equal(second.body.createdDevices, 1);
            assert.equal(second.body.createdServices, 1);
        });

        await t.test('Reject outdated onboarding snapshot', async () => {

            const data = snapshot('Old-Router');

            data.collectedAt = new Date(
                time - 60000
            ).toISOString();

            const r = await send(data);

            assert.equal(r.status, 200);
            assert.equal(r.body.ignored, true);

            const devices = await inventory();

            assert.equal(
                devices.some(d => d.name === 'Old-Router'),
                false
            );
        });

        await t.test('Manual deletion creates exclusions', async () => {

            const removed = await request(
                'DELETE',
                `/devices/${deviceId}/services/${serviceId}`
            );

            assert.equal(removed.status, 200);

            const r = await send(snapshot());

            assert.equal(r.status, 200);
            assert.equal(r.body.createdServices, 0);
            assert.equal(r.body.matchedServices, 0);

            const device = await request(
                'DELETE',
                `/devices/${deviceId}`
            );

            assert.equal(device.status, 200);

            const again = await send(snapshot());

            assert.equal(again.status, 200);
            assert.equal(again.body.createdDevices, 0);
            assert.equal(again.body.createdServices, 0);
            assert.equal(again.body.matchedHosts, 0);
        });

        await t.test('Manual registration removes exclusions', async () => {

            const device = await request(
                'POST', '/devices', {
                    name: hostName,
                    collector_id: collectorId,
                    ip_address: '192.0.2.80',
                    device_type: 'ROUTER'
                }
            );

            assert.equal(device.status, 201);

            deviceId = device.body.id;

            const before = await send(snapshot());

            assert.equal(before.status, 200);
            assert.equal(before.body.matchedHosts, 1);
            assert.equal(before.body.matchedServices, 0);

            const service = await request(
                'POST',
                `/devices/${deviceId}/services`,
                {
                    name: serviceName,
                    check_type: 'ICMP'
                }
            );

            assert.equal(service.status, 201);

            const after = await send(snapshot());

            assert.equal(after.status, 200);
            assert.equal(after.body.matchedHosts, 1);
            assert.equal(after.body.matchedServices, 1);

            const exclusions = await pool.query(`
                SELECT service_name
                FROM onboarding_exclusions
                WHERE tenant_id = $1
                  AND collector_id = $2
                  AND host_name = $3
                  AND service_name IN ('', $4)
            `, [
                tenantId,
                collectorId,
                hostName,
                serviceName
            ]);

            assert.equal(exclusions.rowCount, 0);
        });

    } finally {

        try {

            if (server) {
                await new Promise(resolve =>
                    server.close(resolve)
                );
            }

            if (safeDatabase) {
                await cleanup();
            }

        } finally {
            await pool.end();
        }
    }
});