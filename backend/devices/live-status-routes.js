const express = require('express');

function createLiveStatusRouter(pool) {

    const router = express.Router();

    router.use((req, res, next) => {

        if (!req.user?.tenantId) {
            return res.status(401).json({
                error: 'Authentication required'
            });
        }

        res.set('Cache-Control', 'no-store');

        next();
    });

    router.get('/devices', async (req, res) => {

        try {

            const result = await pool.query(`
                SELECT
                    d.id,
                    d.name,
                    d.ip_address,
                    d.device_type,
                    d.collector_id,

                    COALESCE(l.status, 'UNKNOWN')
                        AS status,

                    l.has_been_checked,
                    l.state_type,
                    l.current_attempt,
                    l.max_attempts,
                    l.last_check,
                    l.next_check,
                    l.plugin_output,
                    l.latency,
                    l.execution_time,
                    l.collected_at,
                    l.received_at,

                    CASE
                        WHEN l.received_at IS NULL
                            THEN 'UNKNOWN'

                        WHEN h.last_seen_at IS NULL
                            THEN 'STALE'

                        WHEN NOW() - h.last_seen_at
                            > INTERVAL '30 seconds'
                            THEN 'STALE'

                        WHEN NOW() - l.received_at
                            > INTERVAL '30 seconds'
                            THEN 'STALE'

                        ELSE 'LIVE'
                    END AS data_status

                FROM devices d

                LEFT JOIN device_live_status l
                    ON l.device_id = d.id

                LEFT JOIN collector_heartbeat h
                    ON h.tenant_id = d.tenant_id
                    AND h.collector_id = d.collector_id

                WHERE d.tenant_id = $1

                ORDER BY d.name
            `, [req.user.tenantId]);

            return res.json(result.rows);

        } catch (error) {

            console.error(error.message);

            return res.status(500).json({
                error: 'Unable to retrieve device statuses'
            });
        }
    });

    router.get('/devices/:id/services', async (req, res) => {

        try {

            const deviceId = req.params.id;

            if (!/^[1-9][0-9]{0,18}$/.test(deviceId) ||
                BigInt(deviceId) > 9223372036854775807n) {

                return res.status(400).json({
                    error: 'Invalid device ID'
                });
            }

            const device = await pool.query(`
                SELECT id
                FROM devices
                WHERE id = $1 AND tenant_id = $2
            `, [
                deviceId,
                req.user.tenantId
            ]);

            if (!device.rowCount) {
                return res.status(404).json({
                    error: 'Device not found'
                });
            }

            const result = await pool.query(`
                SELECT
                    s.id,
                    s.device_id,
                    s.name,
                    s.check_type,

                    COALESCE(l.status, 'UNKNOWN')
                        AS status,

                    l.has_been_checked,
                    l.state_type,
                    l.current_attempt,
                    l.max_attempts,
                    l.last_check,
                    l.next_check,
                    l.plugin_output,
                    l.latency,
                    l.execution_time,
                    l.collected_at,
                    l.received_at,

                    CASE
                        WHEN l.received_at IS NULL
                            THEN 'UNKNOWN'

                        WHEN h.last_seen_at IS NULL
                            THEN 'STALE'

                        WHEN NOW() - h.last_seen_at
                            > INTERVAL '30 seconds'
                            THEN 'STALE'

                        WHEN NOW() - l.received_at
                            > INTERVAL '30 seconds'
                            THEN 'STALE'

                        ELSE 'LIVE'
                    END AS data_status

                FROM services s

                JOIN devices d
                    ON d.id = s.device_id

                LEFT JOIN service_live_status l
                    ON l.service_id = s.id

                LEFT JOIN collector_heartbeat h
                    ON h.tenant_id = d.tenant_id
                    AND h.collector_id = d.collector_id

                WHERE d.id = $1
                  AND d.tenant_id = $2

                ORDER BY s.name
            `, [
                deviceId,
                req.user.tenantId
            ]);

            return res.json(result.rows);

        } catch (error) {

            console.error(error.message);

            return res.status(500).json({
                error: 'Unable to retrieve service statuses'
            });
        }
    });

    router.get('/summary', async (req, res) => {

        try {

            const tenantId = req.user.tenantId;

            const result = await pool.query(`
                WITH monitored AS (

                    SELECT
                        'device' AS object_type,

                        CASE
                            WHEN l.received_at IS NULL
                                THEN 'UNKNOWN'

                            WHEN h.last_seen_at IS NULL
                                OR NOW() - h.last_seen_at
                                    > INTERVAL '30 seconds'
                                OR NOW() - l.received_at
                                    > INTERVAL '30 seconds'
                                THEN 'STALE'

                            ELSE l.status
                        END AS status

                    FROM devices d

                    LEFT JOIN device_live_status l
                        ON l.device_id = d.id

                    LEFT JOIN collector_heartbeat h
                        ON h.tenant_id = d.tenant_id
                        AND h.collector_id = d.collector_id

                    WHERE d.tenant_id = $1

                    UNION ALL

                    SELECT
                        'service' AS object_type,

                        CASE
                            WHEN l.received_at IS NULL
                                THEN 'UNKNOWN'

                            WHEN h.last_seen_at IS NULL
                                OR NOW() - h.last_seen_at
                                    > INTERVAL '30 seconds'
                                OR NOW() - l.received_at
                                    > INTERVAL '30 seconds'
                                THEN 'STALE'

                            ELSE l.status
                        END AS status

                    FROM services s

                    JOIN devices d
                        ON d.id = s.device_id

                    LEFT JOIN service_live_status l
                        ON l.service_id = s.id

                    LEFT JOIN collector_heartbeat h
                        ON h.tenant_id = d.tenant_id
                        AND h.collector_id = d.collector_id

                    WHERE d.tenant_id = $1
                )

                SELECT
                    object_type,
                    status,
                    COUNT(*)::INTEGER AS count

                FROM monitored

                GROUP BY object_type, status
            `, [tenantId]);

            const summary = {
                devices: {
                    total: 0,
                    UP: 0,
                    DOWN: 0,
                    UNREACHABLE: 0,
                    PENDING: 0,
                    UNKNOWN: 0,
                    STALE: 0
                },
                services: {
                    total: 0,
                    OK: 0,
                    WARNING: 0,
                    CRITICAL: 0,
                    UNKNOWN: 0,
                    PENDING: 0,
                    STALE: 0
                }
            };

            for (const row of result.rows) {

                const group = row.object_type === 'device'
                    ? summary.devices
                    : summary.services;

                group[row.status] = row.count;
                group.total += row.count;
            }

            return res.json(summary);

        } catch (error) {

            console.error(error.message);

            return res.status(500).json({
                error: 'Unable to retrieve monitoring summary'
            });
        }
    });

    return router;
}

module.exports = { createLiveStatusRouter };