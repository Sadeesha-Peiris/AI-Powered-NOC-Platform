const express = require('express');
const crypto = require('node:crypto');

function createCollectorSettingsRouter(pool) {

    const router = express.Router();

    router.get('/settings', async (req, res) => {

        if (!req.collector) {
            return res.status(401).json({
                error: 'Unauthorized collector'
            });
        }

        let client;

        try {
            client = await pool.connect();

            await client.query(
                'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
            );

            const parameters = [
                req.collector.tenantId,
                req.collector.collectorId
            ];

            const devices = await client.query(`
                SELECT id, name, ip_address, device_type, config_source,
                    check_interval_seconds,
                    retry_interval_seconds,
                    max_check_attempts
                FROM devices
                WHERE tenant_id = $1
                  AND collector_id = $2
                ORDER BY id
            `, parameters);

            const services = await client.query(`
                SELECT d.name AS host_name,
                    s.name AS service_name,
                    s.check_type,
		    s.port,
		    s.config_source,
		    d.config_source AS host_config_source,

                    COALESCE(
                        s.check_interval_seconds,
                        d.check_interval_seconds
                    ) AS check_interval_seconds,

                    COALESCE(
                        s.retry_interval_seconds,
                        d.retry_interval_seconds
                    ) AS retry_interval_seconds,

                    COALESCE(
                        s.max_check_attempts,
                        d.max_check_attempts
                    ) AS max_check_attempts

                FROM services s
                JOIN devices d ON d.id = s.device_id
                WHERE d.tenant_id = $1
                  AND d.collector_id = $2
                ORDER BY d.id, s.id
            `, parameters);

            await client.query('COMMIT');

            const settings = {
                schemaVersion: 1,
                collectorId: req.collector.collectorId,
                devices: devices.rows,
                services: services.rows
            };

            const revision = crypto
                .createHash('sha256')
                .update(JSON.stringify(settings))
                .digest('hex');

            res.set('Cache-Control', 'no-store');

            res.json({
                ...settings,
                revision
            });

        } catch (error) {

            if (client) {
                await client.query('ROLLBACK').catch(() => {});
            }

            console.error(error.message);

            res.status(500).json({
                error: 'Settings retrieval failed'
            });

        } finally {

            if (client) {
                client.release();
            }
        }
    });

    return router;
}

module.exports = { createCollectorSettingsRouter };