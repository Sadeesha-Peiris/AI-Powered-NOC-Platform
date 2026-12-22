const express = require('express');

const {
    createMetricsClient
} = require('./metrics-client');

function createDeviceMetricsRouter(
    pool,
    metricsClient = createMetricsClient()
) {

    const router = express.Router();

    function validId(value) {
        return /^\d+$/.test(String(value)) &&
            Number(value) > 0 &&
            Number(value) <= 2147483647;
    }

    router.get('/:id/metrics', async (req, res) => {

        res.set('Cache-Control', 'no-store');

        if (!req.user || !validId(req.user.tenantId)) {
            return res.status(401).json({
                error: 'Unauthorized'
            });
        }

        if (!validId(req.params.id)) {
            return res.status(400).json({
                error: 'Invalid device ID'
            });
        }

        const tenantId = Number(req.user.tenantId);
        const deviceId = Number(req.params.id);

        let device;

        try {

            const result = await pool.query(
                `SELECT
                    id,
                    tenant_id,
                    collector_id,
                    name,
                    ip_address,
                    device_type
                 FROM devices
                 WHERE id = $1
                   AND tenant_id = $2`,
                [deviceId, tenantId]
            );

            if (result.rows.length === 0) {
                return res.status(404).json({
                    error: 'Device not found'
                });
            }

            device = result.rows[0];

        } catch {

            return res.status(500).json({
                error: 'Unable to retrieve device'
            });
        }

        try {

            const performance =
                await metricsClient.getDeviceMetrics(device);

            return res.json({
                device_id: device.id,
                tenant_id: device.tenant_id,
                collector_id: device.collector_id,
                device_name: device.name,
                ...performance
            });

        } catch {

            return res.status(503).json({
                error: 'Monitoring metrics are unavailable',
                data_status: 'UNAVAILABLE',
                device_id: device.id
            });
        }
    });

    return router;
}

module.exports = {
    createDeviceMetricsRouter
};