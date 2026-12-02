const express = require('express');

function createSettingsRouter(pool) {

    const router = express.Router();

    const fields = {
        check_interval_seconds: [10, 86400],
        retry_interval_seconds: [10, 3600],
        max_check_attempts: [1, 20]
    };

    function validate(body, nullable = false) {

        if (!body || typeof body !== 'object' ||
            Array.isArray(body)) {
            return false;
        }

        return Object.keys(fields).every(key => {

            const value = body[key];

            if (nullable && value === null) {
                return true;
            }

            const [min, max] = fields[key];

            return Number.isInteger(value) &&
                value >= min && value <= max;
        });
    }

    const handle = fn => async (req, res) => {
        try {
            await fn(req, res);
        } catch (error) {
            console.error(error.message);
            res.status(500).json({
                error: 'Monitoring settings operation failed'
            });
        }
    };

    router.use((req, res, next) => {

        if (!req.user ||
            !Number.isInteger(req.user.tenantId) ||
            req.user.tenantId < 1) {
            return res.status(401).json({
                error: 'Unauthorized'
            });
        }

        next();
    });

    router.param('id', (req, res, next, id) => {
        if (!/^\d+$/.test(id) ||
            Number(id) < 1 ||
            Number(id) > 2147483647) {
            return res.status(400).json({
                error: 'Invalid device ID'
            });
        }

        next();
    });

    router.param('serviceId', (req, res, next, id) => {
        if (!/^\d+$/.test(id) ||
            Number(id) < 1 ||
            Number(id) > 2147483647) {
            return res.status(400).json({
                error: 'Invalid service ID'
            });
        }

        next();
    });

    // GET DEVICE SETTINGS

    router.get('/:id/settings', handle(async (req, res) => {

        const result = await pool.query(`
            SELECT id, name,
                check_interval_seconds,
                retry_interval_seconds,
                max_check_attempts
            FROM devices
            WHERE id = $1 AND tenant_id = $2
        `, [req.params.id, req.user.tenantId]);

        if (!result.rowCount) {
            return res.status(404).json({
                error: 'Device not found'
            });
        }

        res.json(result.rows[0]);
    }));

    // UPDATE DEVICE SETTINGS

    router.put('/:id/settings', handle(async (req, res) => {

        if (!validate(req.body)) {
            return res.status(400).json({
                error: 'Invalid monitoring settings'
            });
        }

        const b = req.body;

        const result = await pool.query(`
            UPDATE devices SET
                check_interval_seconds = $1,
                retry_interval_seconds = $2,
                max_check_attempts = $3,
                updated_at = NOW()
            WHERE id = $4 AND tenant_id = $5
            RETURNING *
        `, [
            b.check_interval_seconds,
            b.retry_interval_seconds,
            b.max_check_attempts,
            req.params.id,
            req.user.tenantId
        ]);

        if (!result.rowCount) {
            return res.status(404).json({
                error: 'Device not found'
            });
        }

        res.json(result.rows[0]);
    }));

    // GET EFFECTIVE SERVICE SETTINGS

    router.get('/:id/services/:serviceId/settings',
        handle(async (req, res) => {

            const result = await pool.query(`
                SELECT s.id, s.name,

                    s.check_interval_seconds,
                    s.retry_interval_seconds,
                    s.max_check_attempts,

                    COALESCE(
                        s.check_interval_seconds,
                        d.check_interval_seconds
                    ) AS effective_check_interval_seconds,

                    COALESCE(
                        s.retry_interval_seconds,
                        d.retry_interval_seconds
                    ) AS effective_retry_interval_seconds,

                    COALESCE(
                        s.max_check_attempts,
                        d.max_check_attempts
                    ) AS effective_max_check_attempts

                FROM services s
                JOIN devices d ON d.id = s.device_id

                WHERE d.id = $1
                  AND s.id = $2
                  AND d.tenant_id = $3
            `, [
                req.params.id,
                req.params.serviceId,
                req.user.tenantId
            ]);

            if (!result.rowCount) {
                return res.status(404).json({
                    error: 'Service not found'
                });
            }

            res.json(result.rows[0]);
        })
    );

    // UPDATE SERVICE SETTINGS

    router.put('/:id/services/:serviceId/settings',
        handle(async (req, res) => {

            if (!validate(req.body, true)) {
                return res.status(400).json({
                    error: 'Invalid service monitoring settings'
                });
            }

            const b = req.body;

            const result = await pool.query(`
                UPDATE services s SET
                    check_interval_seconds = $1,
                    retry_interval_seconds = $2,
                    max_check_attempts = $3,
                    updated_at = NOW()

                FROM devices d

                WHERE s.device_id = d.id
                  AND d.id = $4
                  AND s.id = $5
                  AND d.tenant_id = $6

                RETURNING s.*
            `, [
                b.check_interval_seconds,
                b.retry_interval_seconds,
                b.max_check_attempts,
                req.params.id,
                req.params.serviceId,
                req.user.tenantId
            ]);

            if (!result.rowCount) {
                return res.status(404).json({
                    error: 'Service not found'
                });
            }

            res.json(result.rows[0]);
        })
    );

    return router;
}

module.exports = { createSettingsRouter };