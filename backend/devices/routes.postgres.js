const express = require('express');
const { isIP } = require('node:net');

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

        const result = await pool.query(`
            INSERT INTO devices
            (tenant_id, collector_id, name,
             ip_address, device_type)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *
        `, [
            req.user.tenantId,
            b.collector_id.trim(),
            b.name.trim(),
            b.ip_address,
            b.device_type
        ]);

        res.status(201).json(result.rows[0]);
    }));

    // UPDATE DEVICE

    router.put('/:id', handle(async (req, res) => {

        const b = req.body || {};

        validateDevice(b);

        const result = await pool.query(`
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

        if (!result.rowCount) {
            fail(404, 'Device not found');
        }

        res.json(result.rows[0]);
    }));

    // DELETE DEVICE

    router.delete('/:id', handle(async (req, res) => {

        const result = await pool.query(`
            DELETE FROM devices
            WHERE id = $1 AND tenant_id = $2
            RETURNING id
        `, [req.params.id, req.user.tenantId]);

        if (!result.rowCount) {
            fail(404, 'Device not found');
        }

        res.json({ success: true });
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

        const result = await pool.query(`
            INSERT INTO services
            (device_id, name, check_type, port)
            SELECT id, $1, $2, $3
            FROM devices
            WHERE id = $4 AND tenant_id = $5
            RETURNING *
        `, [
            b.name.trim(),
            b.check_type,
            b.port ?? null,
            req.params.id,
            req.user.tenantId
        ]);

        if (!result.rowCount) {
            fail(404, 'Device not found');
        }

        res.status(201).json(result.rows[0]);
    }));

    // UPDATE SERVICE

    router.put('/:id/services/:serviceId',
        handle(async (req, res) => {

            const b = req.body || {};

            validateService(b);

            const result = await pool.query(`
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

            if (!result.rowCount) {
                fail(404, 'Service not found');
            }

            res.json(result.rows[0]);
        })
    );

    // DELETE SERVICE

    router.delete('/:id/services/:serviceId',
        handle(async (req, res) => {

            const result = await pool.query(`
                DELETE FROM services s
                USING devices d
                WHERE s.device_id = d.id
                    AND s.id = $1
                    AND d.id = $2
                    AND d.tenant_id = $3
                RETURNING s.id
            `, [
                req.params.serviceId,
                req.params.id,
                req.user.tenantId
            ]);

            if (!result.rowCount) {
                fail(404, 'Service not found');
            }

            res.json({ success: true });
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