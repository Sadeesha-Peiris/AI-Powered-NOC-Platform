const express = require('express');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');

async function ensurePerformanceSchema(pool) {
    await pool.query(fs.readFileSync(
        path.join(__dirname, '../database/postgresql/performance-sources-schema.sql'),
        'utf8'
    ));
}

function requireManager(req, res, next) {
    if (!['admin', 'engineer'].includes(req.collectorManager?.role)) {
        return res.status(403).json({ error: 'Permission denied' });
    }

    res.set('Cache-Control', 'no-store');
    next();
}

function createDevicePerformanceRouter(pool, authenticate) {
    const router = express.Router();

    router.get('/:id/performance', authenticate, requireManager, async (req, res) => {
        const result = await pool.query(`
            SELECT
                d.id AS device_id,
                p.target_address,
                COALESCE(p.snmp_enabled, FALSE) AS snmp_enabled,
                COALESCE(p.netdata_enabled, FALSE) AS netdata_enabled,
                COALESCE(p.node_enabled, FALSE) AS node_enabled,
                COALESCE(p.snmp_port, 161) AS snmp_port,
                COALESCE(p.netdata_port, 19999) AS netdata_port,
                COALESCE(p.node_port, 9100) AS node_port
            FROM devices d
            LEFT JOIN device_performance_sources p ON p.device_id = d.id
            WHERE d.id = $1 AND d.tenant_id = $2
        `, [req.params.id, req.collectorManager.tenantId]);

        if (!result.rowCount) return res.sendStatus(404);

        res.json(result.rows[0]);
    });

    router.put('/:id/performance', authenticate, requireManager, async (req, res) => {
        const body = req.body || {};

        const flags = [
            body.snmp_enabled,
            body.netdata_enabled,
            body.node_enabled
        ];

        const ports = [
            body.snmp_port,
            body.netdata_port,
            body.node_port
        ];

        const address = String(body.target_address || '').trim() || null;

        if (flags.some(value => typeof value !== 'boolean') ||
            ports.some(port => !Number.isInteger(port) || port < 1 || port > 65535)) {
            return res.status(400).json({ error: 'Invalid source settings' });
        }

        const device = await pool.query(`
            SELECT id, ip_address
            FROM devices
            WHERE id = $1 AND tenant_id = $2
        `, [req.params.id, req.collectorManager.tenantId]);

        if (!device.rowCount) return res.sendStatus(404);

        const endpoint = address || device.rows[0].ip_address;

        if (flags.some(Boolean) && (
            net.isIP(endpoint) !== 4 ||
            endpoint.startsWith('127.') ||
            endpoint === '0.0.0.0'
        )) {
            return res.status(400).json({
                error: 'Enter a reachable IPv4 monitoring address'
            });
        }

        const result = await pool.query(`
            INSERT INTO device_performance_sources (
                device_id, target_address,
                snmp_enabled, netdata_enabled, node_enabled,
                snmp_port, netdata_port, node_port
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            ON CONFLICT (device_id) DO UPDATE SET
                target_address = EXCLUDED.target_address,
                snmp_enabled = EXCLUDED.snmp_enabled,
                netdata_enabled = EXCLUDED.netdata_enabled,
                node_enabled = EXCLUDED.node_enabled,
                snmp_port = EXCLUDED.snmp_port,
                netdata_port = EXCLUDED.netdata_port,
                node_port = EXCLUDED.node_port,
                updated_at = NOW()
            RETURNING *
        `, [req.params.id, address, ...flags, ...ports]);

        res.json(result.rows[0]);
    });

    return router;
}

function createPerformanceTargetsRouter(pool) {
    const router = express.Router();

    router.get('/', async (req, res) => {
        const tenantId = req.user?.tenantId;

        if (!tenantId) return res.sendStatus(401);

        const result = await pool.query(`
            SELECT
                d.id, d.name, d.ip_address,
                d.device_type, d.collector_id, p.*
            FROM devices d
            JOIN device_performance_sources p
                ON p.device_id = d.id
            JOIN collector_registry r
                ON r.collector_id = d.collector_id
                AND r.tenant_id = d.tenant_id
                AND r.enabled = TRUE
            WHERE d.tenant_id = $1
                AND (p.snmp_enabled OR p.netdata_enabled OR p.node_enabled)
            ORDER BY d.id
        `, [tenantId]);

        res.set('Cache-Control', 'no-store');
        res.json(result.rows);
    });

    return router;
}

module.exports = {
    ensurePerformanceSchema,
    createDevicePerformanceRouter,
    createPerformanceTargetsRouter
};
