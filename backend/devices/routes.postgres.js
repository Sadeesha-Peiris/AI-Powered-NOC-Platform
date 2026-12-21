const express = require('express');
const { isIP } = require('node:net');

const { lockInventory } = require('./inventory-lock');

const DEVICE_TYPES = [
    'ROUTER', 'SWITCH', 'FIREWALL', 'SERVER', 'OTHER'
];

const CHECK_TYPES = [
    'ICMP', 'SNMP', 'TCP', 'SSH', 'HTTP', 'HTTPS', 'OTHER'
];

function createDeviceRouter(pool) {

    const router = express.Router();

    const validId = value =>
        /^\d+$/.test(String(value)) &&
        Number(value) > 0 &&
        Number(value) <= 2147483647;

    const validText = value =>
        typeof value === 'string' &&
        value.trim().length > 0;

    function fail(status, message) {
        throw Object.assign(new Error(message), { status });
    }

    function validateDevice(body) {

        if (!validText(body.name) ||
            !validText(body.collector_id) ||
            !isIP(body.ip_address || '') ||
            !DEVICE_TYPES.includes(body.device_type)) {

            fail(400, 'Invalid device information');
        }
    }

    function validateService(body) {

        if (!validText(body.name) ||
            !CHECK_TYPES.includes(body.check_type)) {

            fail(400, 'Invalid service information');
        }

        if (body.port != null &&
            (!Number.isInteger(body.port) ||
             body.port < 1 ||
             body.port > 65535)) {

            fail(400, 'Invalid port');
        }
    }
function validateManagedDevice(body) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(
        body.name.trim()
    )) {
        fail(400, 'Invalid Nagios device name');
    }

    if (isIP(body.ip_address) !== 4) {
        fail(400, 'Portal provisioning currently requires IPv4');
    }
}

function validateManagedService(body) {
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._\/-]{0,127}$/.test(
        body.name.trim()
    )) {
        fail(400, 'Invalid Nagios service name');
    }

    if (!['ICMP', 'SSH', 'TCP', 'HTTP', 'HTTPS'].includes(
        body.check_type
    )) {
        fail(400, 'Check type requires manual configuration');
    }

    if (body.check_type === 'TCP' && body.port == null) {
        fail(400, 'TCP port is required');
    }
}
    const handle = fn => async (req, res, next) => {
        try {
            await fn(req, res);
        } catch (error) {
            next(error);
        }
    };

    router.use((req, res, next) => {

        if (!req.user || !validId(req.user.tenantId)) {
            return res.status(401).json({
                error: 'Unauthorized'
            });
        }

        next();
    });

    router.param('id', (req, res, next, id) => {
        if (!validId(id)) {
            return res.status(400).json({
                error: 'Invalid device ID'
            });
        }

        next();
    });

    router.param('serviceId', (req, res, next, id) => {
        if (!validId(id)) {
            return res.status(400).json({
                error: 'Invalid service ID'
            });
        }

        next();
    });

    // LIST DEVICES

    router.get('/', handle(async (req, res) => {

        const result = await pool.query(`
            SELECT * FROM devices
            WHERE tenant_id = $1
            ORDER BY id DESC
        `, [req.user.tenantId]);

        res.json(result.rows);
    }));

    // GET DEVICE

    router.get('/:id', handle(async (req, res) => {

        const result = await pool.query(`
            SELECT * FROM devices
            WHERE id = $1 AND tenant_id = $2
        `, [req.params.id, req.user.tenantId]);

        if (!result.rowCount) {
            fail(404, 'Device not found');
        }

        res.json(result.rows[0]);
    }));

    // CREATE DEVICE

router.post('/', handle(async (req, res) => {

    const b = req.body || {};

    validateDevice(b);
const configSource = b.config_source ?? 'EXTERNAL';

if (!['EXTERNAL', 'PORTAL'].includes(configSource)) {
    fail(400, 'Invalid configuration source');
}

    const client = await pool.connect();

    try {

        await client.query('BEGIN');
	await lockInventory(client, req.user.tenantId);

        const result = await client.query(`
            INSERT INTO devices
(tenant_id, collector_id, name,
 ip_address, device_type, config_source)
VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING *
        `, [
            req.user.tenantId,
            b.collector_id.trim(),
            b.name.trim(),
            b.ip_address,
b.device_type,
configSource
        ]);
if (configSource === 'PORTAL') {
    validateManagedDevice(b);
}
        await client.query(`
            DELETE FROM onboarding_exclusions
            WHERE tenant_id = $1
              AND collector_id = $2
              AND host_name = $3
              AND service_name = ''
        `, [
            req.user.tenantId,
            b.collector_id.trim(),
            b.name.trim()
        ]);

        await client.query('COMMIT');

        res.status(201).json(result.rows[0]);

    } catch (error) {

        await client.query('ROLLBACK');
        throw error;

    } finally {

        client.release();
    }
}));

    // UPDATE DEVICE

router.put('/:id', handle(async (req, res) => {

    const b = req.body || {};
    validateDevice(b);

    const client = await pool.connect();

    try {

        await client.query('BEGIN');
        await lockInventory(client, req.user.tenantId);

        const previous = await client.query(`
            SELECT name, collector_id, config_source
            FROM devices
            WHERE id = $1 AND tenant_id = $2
            FOR UPDATE
        `, [req.params.id, req.user.tenantId]);

        if (!previous.rowCount) {
            fail(404, 'Device not found');
        }

        const old = previous.rows[0];
if (old.config_source === 'PORTAL') {
    validateManagedDevice(b);
}

if (b.config_source != null &&
    b.config_source !== old.config_source) {
    fail(400, 'Configuration source cannot be changed');
}
        const result = await client.query(`
            UPDATE devices SET
                collector_id = $1,
                name = $2,
                ip_address = $3,
                device_type = $4,
                updated_at = NOW()
            WHERE id = $5 AND tenant_id = $6
            RETURNING *
        `, [
            b.collector_id.trim(),
            b.name.trim(),
            b.ip_address,
            b.device_type,
            req.params.id,
            req.user.tenantId
        ]);

        const updated = result.rows[0];

        if (old.name !== updated.name ||
            old.collector_id !== updated.collector_id) {

            await client.query(`
                INSERT INTO onboarding_exclusions (
                    tenant_id, collector_id,
                    host_name, service_name
                )
                VALUES ($1, $2, $3, '')
                ON CONFLICT DO NOTHING
            `, [
                req.user.tenantId,
                old.collector_id,
                old.name
            ]);

            await client.query(`
                INSERT INTO onboarding_exclusions (
                    tenant_id, collector_id,
                    host_name, service_name
                )
                SELECT tenant_id, $4, $5, service_name
                FROM onboarding_exclusions
                WHERE tenant_id = $1
                  AND collector_id = $2
                  AND host_name = $3
                  AND service_name <> ''
                ON CONFLICT DO NOTHING
            `, [
                req.user.tenantId,
                old.collector_id,
                old.name,
                updated.collector_id,
                updated.name
            ]);

            await client.query(`
                DELETE FROM onboarding_exclusions
                WHERE tenant_id = $1
                  AND collector_id = $2
                  AND host_name = $3
                  AND service_name = ''
            `, [
                req.user.tenantId,
                updated.collector_id,
                updated.name
            ]);
        }

        await client.query('COMMIT');

        res.json(updated);

    } catch (error) {

        await client.query('ROLLBACK');
        throw error;

    } finally {

        client.release();
    }
}));

    // DELETE DEVICE

router.delete('/:id', handle(async (req, res) => {

    const client = await pool.connect();

    try {

        await client.query('BEGIN');
	await lockInventory(client, req.user.tenantId);

        const result = await client.query(`
            DELETE FROM devices
            WHERE id = $1 AND tenant_id = $2
            RETURNING id, collector_id, name
        `, [req.params.id, req.user.tenantId]);

        if (!result.rowCount) {
            fail(404, 'Device not found');
        }

        const device = result.rows[0];

        await client.query(`
            INSERT INTO onboarding_exclusions (
                tenant_id,
                collector_id,
                host_name,
                service_name
            )
            VALUES ($1, $2, $3, '')
            ON CONFLICT DO NOTHING
        `, [
            req.user.tenantId,
            device.collector_id,
            device.name
        ]);

        await client.query('COMMIT');

        res.json({ success: true });

    } catch (error) {

        await client.query('ROLLBACK');
        throw error;

    } finally {

        client.release();
    }
}));

    // LIST SERVICES

    router.get('/:id/services', handle(async (req, res) => {

        const result = await pool.query(`
            SELECT d.id AS device_id,
                COALESCE(
                    json_agg(s ORDER BY s.id)
                    FILTER (WHERE s.id IS NOT NULL),
                    '[]'::json
                ) AS services
            FROM devices d
            LEFT JOIN services s ON s.device_id = d.id
            WHERE d.id = $1 AND d.tenant_id = $2
            GROUP BY d.id
        `, [req.params.id, req.user.tenantId]);

        if (!result.rowCount) {
            fail(404, 'Device not found');
        }

        res.json(result.rows[0].services);
    }));

    // CREATE SERVICE

router.post('/:id/services', handle(async (req, res) => {

    const b = req.body || {};

    validateService(b);

    const client = await pool.connect();

    try {

        await client.query('BEGIN');
	await lockInventory(client, req.user.tenantId);

        const device = await client.query(`
            SELECT id, name, collector_id, config_source
            FROM devices
            WHERE id = $1 AND tenant_id = $2
            FOR UPDATE
        `, [
            req.params.id,
            req.user.tenantId
        ]);

        if (!device.rowCount) {
            fail(404, 'Device not found');
        }

        const host = device.rows[0];
const configSource = host.config_source;

if (configSource === 'PORTAL') {
    validateManagedService(b);
}

        const result = await client.query(`
            INSERT INTO services
(device_id, name, check_type, port, config_source)
VALUES ($1, $2, $3, $4, $5)
            RETURNING *
        `, [
            host.id,
b.name.trim(),
b.check_type,
b.port ?? null,
configSource
        ]);

        await client.query(`
            DELETE FROM onboarding_exclusions
            WHERE tenant_id = $1
              AND collector_id = $2
              AND host_name = $3
              AND service_name = $4
        `, [
            req.user.tenantId,
            host.collector_id,
            host.name,
            b.name.trim()
        ]);

        await client.query('COMMIT');

        res.status(201).json(result.rows[0]);

    } catch (error) {

        await client.query('ROLLBACK');
        throw error;

    } finally {

        client.release();
    }
}));

    // UPDATE SERVICE

router.put('/:id/services/:serviceId',
    handle(async (req, res) => {

        const b = req.body || {};
        validateService(b);

        const client = await pool.connect();

        try {

            await client.query('BEGIN');
            await lockInventory(client, req.user.tenantId);

            const previous = await client.query(`
                SELECT
                    s.name AS service_name,
                    d.name AS host_name,
                    d.collector_id,
s.config_source
                FROM services s
                JOIN devices d ON d.id = s.device_id
                WHERE s.id = $1
                  AND d.id = $2
                  AND d.tenant_id = $3
                FOR UPDATE OF s
            `, [
                req.params.serviceId,
                req.params.id,
                req.user.tenantId
            ]);

            if (!previous.rowCount) {
                fail(404, 'Service not found');
            }

            const old = previous.rows[0];
if (old.config_source === 'PORTAL') {
    validateManagedService(b);
}

if (b.config_source != null &&
    b.config_source !== old.config_source) {
    fail(400, 'Configuration source cannot be changed');
}

            const result = await client.query(`
                UPDATE services s SET
                    name = $1,
                    check_type = $2,
                    port = $3,
                    updated_at = NOW()
                FROM devices d
                WHERE s.device_id = d.id
                  AND s.id = $4
                  AND d.id = $5
                  AND d.tenant_id = $6
                RETURNING s.*
            `, [
                b.name.trim(),
                b.check_type,
                b.port ?? null,
                req.params.serviceId,
                req.params.id,
                req.user.tenantId
            ]);

            const updated = result.rows[0];

            if (old.service_name !== updated.name) {

                await client.query(`
                    INSERT INTO onboarding_exclusions (
                        tenant_id, collector_id,
                        host_name, service_name
                    )
                    VALUES ($1, $2, $3, $4)
                    ON CONFLICT DO NOTHING
                `, [
                    req.user.tenantId,
                    old.collector_id,
                    old.host_name,
                    old.service_name
                ]);

                await client.query(`
                    DELETE FROM onboarding_exclusions
                    WHERE tenant_id = $1
                      AND collector_id = $2
                      AND host_name = $3
                      AND service_name = $4
                `, [
                    req.user.tenantId,
                    old.collector_id,
                    old.host_name,
                    updated.name
                ]);
            }

            await client.query('COMMIT');

            res.json(updated);

        } catch (error) {

            await client.query('ROLLBACK');
            throw error;

        } finally {

            client.release();
        }
    })
);

    // DELETE SERVICE

router.delete('/:id/services/:serviceId',
    handle(async (req, res) => {

        const client = await pool.connect();

        try {

            await client.query('BEGIN');
	    await lockInventory(client, req.user.tenantId);

            const result = await client.query(`
                DELETE FROM services s
                USING devices d
                WHERE s.device_id = d.id
                    AND s.id = $1
                    AND d.id = $2
                    AND d.tenant_id = $3
                RETURNING
                    s.name AS service_name,
                    d.name AS host_name,
                    d.collector_id
            `, [
                req.params.serviceId,
                req.params.id,
                req.user.tenantId
            ]);

            if (!result.rowCount) {
                fail(404, 'Service not found');
            }

            const service = result.rows[0];

            await client.query(`
                INSERT INTO onboarding_exclusions (
                    tenant_id,
                    collector_id,
                    host_name,
                    service_name
                )
                VALUES ($1, $2, $3, $4)
                ON CONFLICT DO NOTHING
            `, [
                req.user.tenantId,
                service.collector_id,
                service.host_name,
                service.service_name
            ]);

            await client.query('COMMIT');

            res.json({ success: true });

        } catch (error) {

            await client.query('ROLLBACK');
            throw error;

        } finally {

            client.release();
        }
    })
);

    // ERROR HANDLING

    router.use((error, req, res, next) => {

        if (error.code === '23505') {
            return res.status(409).json({
                error: 'Duplicate record'
            });
        }

        if (error.code === '23503') {
            return res.status(409).json({
                error: 'Record has related monitoring history'
            });
        }

        if (error.status) {
            return res.status(error.status).json({
                error: error.message
            });
        }

        console.error(error.message);

        res.status(500).json({
            error: 'Internal server error'
        });
    });

    return router;
}

module.exports = { createDeviceRouter };