const express = require('express');
const crypto = require('node:crypto');
const { hashKey } = require('./collector-registry');

function createCollectorManagementRouter(pool, authenticate) {
    const router = express.Router();

    router.use(authenticate);

    router.use((req, res, next) => {
        const manager = req.collectorManager;

        if (!manager || !manager.tenantId) {
            return res.status(401).json({
                error: 'Authentication required'
            });
        }

        if (!['admin', 'engineer'].includes(manager.role)) {
            return res.status(403).json({
                error: 'Permission denied'
            });
        }

        res.set('Cache-Control', 'no-store');
        next();
    });

    const fields = 'collector_id, display_name, location, enabled, created_at, updated_at';

    const safe = handler => (req, res, next) =>
        Promise.resolve(handler(req, res)).catch(next);

    router.get('/', safe(async (req, res) => {
        const result = await pool.query(`
            SELECT ${fields}
            FROM collector_registry
            WHERE tenant_id = $1
            AND enabled = TRUE
            ORDER BY collector_id
        `, [req.collectorManager.tenantId]);

        res.json(result.rows);
    }));

    router.post('/', safe(async (req, res) => {
        const id = String(req.body.collector_id || '').trim();
        const name = String(req.body.display_name || '').trim();
        const location = String(req.body.location || '').trim();

        if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(id) ||
            !name || name.length > 100 || location.length > 200) {
            return res.status(400).json({
                error: 'Invalid collector details'
            });
        }

        const key = crypto.randomBytes(32).toString('hex');

        const result = await pool.query(`
            INSERT INTO collector_registry
                (tenant_id, collector_id, display_name, location, key_hash)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (tenant_id, collector_id) DO NOTHING
            RETURNING ${fields}
        `, [
            req.collectorManager.tenantId,
            id, name, location, hashKey(key)
        ]);

        if (!result.rowCount) {
            return res.status(409).json({
                error: 'Collector ID already exists'
            });
        }

        res.status(201).json({
            ...result.rows[0],
            authentication_key: key
        });
    }));

    router.put('/:id', safe(async (req, res) => {
        const name = String(req.body.display_name || '').trim();
        const location = String(req.body.location || '').trim();

        if (!name || name.length > 100 || location.length > 200) {
            return res.status(400).json({
                error: 'Invalid collector details'
            });
        }

        const result = await pool.query(`
            UPDATE collector_registry
            SET display_name = $3,
                location = $4,
                updated_at = NOW()
            WHERE tenant_id = $1 AND collector_id = $2
            RETURNING ${fields}
        `, [
            req.collectorManager.tenantId,
            req.params.id, name, location
        ]);

        if (!result.rowCount) {
            return res.status(404).json({
                error: 'Collector not found'
            });
        }

        res.json(result.rows[0]);
    }));

    router.post('/:id/rotate-key', safe(async (req, res) => {
        const key = crypto.randomBytes(32).toString('hex');

        const result = await pool.query(`
            UPDATE collector_registry
            SET key_hash = $3, updated_at = NOW()
            WHERE tenant_id = $1
                AND collector_id = $2 AND enabled = TRUE
            RETURNING ${fields}
        `, [
            req.collectorManager.tenantId,
            req.params.id,
            hashKey(key)
        ]);

        if (!result.rowCount) {
            return res.status(404).json({
                error: 'Active collector not found'
            });
        }

        res.json({
            ...result.rows[0],
            authentication_key: key
        });
    }));

    router.delete('/:id', safe(async (req, res) => {
        const result = await pool.query(`
            UPDATE collector_registry
            SET enabled = FALSE, updated_at = NOW()
            WHERE tenant_id = $1 AND collector_id = $2
            AND NOT EXISTS (
                SELECT 1 FROM devices
                WHERE tenant_id = $1 AND collector_id = $2
            )
            RETURNING collector_id
        `, [
            req.collectorManager.tenantId,
            req.params.id
        ]);

        if (!result.rowCount) {
            return res.status(409).json({
                error: 'Collector not found or still assigned to devices'
            });
        }

        res.json({ success: true });
    }));

    router.use((error, req, res, next) => {
        console.error('Collector management error:', error.code);
        res.status(500).json({
            error: 'Collector operation failed'
        });
    });

    return router;
}

module.exports = { createCollectorManagementRouter };
