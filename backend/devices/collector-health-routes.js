const express = require('express');

function createCollectorHealthRouter(pool) {

    const router = express.Router();

    router.get('/', async (req, res) => {

        const tenantId = req.user?.tenantId;

        if (!tenantId) {
            return res.status(401).json({
                error: 'Authentication required'
            });
        }

        try {

            const result = await pool.query(`
                WITH collectors AS (
                    SELECT DISTINCT collector_id
                    FROM devices
                    WHERE tenant_id = $1

                    UNION

                    SELECT collector_id
                    FROM collector_heartbeat
                    WHERE tenant_id = $1
                )
                SELECT
                    c.collector_id,
                    COALESCE(r.display_name, c.collector_id) AS display_name,
                    COALESCE(r.location, '') AS location,
                    COALESCE(r.enabled, FALSE) AS enabled,
                    h.last_seen_at,
                    h.last_collected_at,

                    COALESCE(h.host_count, 0)
                        AS host_count,

                    COALESCE(h.service_count, 0)
                        AS service_count,

                    COALESCE(h.matched_host_count, 0)
                        AS matched_host_count,

                    COALESCE(h.matched_service_count, 0)
                        AS matched_service_count,

                    ROUND(EXTRACT(EPOCH FROM (
                        NOW() - h.last_seen_at
                    )))::INTEGER
                        AS heartbeat_age_seconds,

                    CASE
                        WHEN r.enabled = FALSE
                            THEN 'DISABLED'
                        WHEN h.last_seen_at IS NULL
                            THEN 'PENDING'

                        WHEN NOW() - h.last_seen_at
                            <= INTERVAL '30 seconds'
                            THEN 'ONLINE'

                        WHEN NOW() - h.last_seen_at
                            <= INTERVAL '60 seconds'
                            THEN 'DELAYED'

                        ELSE 'OFFLINE'
                    END AS status

                FROM collectors c

                LEFT JOIN collector_heartbeat h
                    ON h.collector_id = c.collector_id
                    AND h.tenant_id = $1

                LEFT JOIN collector_registry r
                    ON r.collector_id = c.collector_id
                    AND r.tenant_id = $1

                WHERE r.enabled IS DISTINCT FROM FALSE
                ORDER BY c.collector_id
            `, [tenantId]);

            res.set('Cache-Control', 'no-store');

            return res.json(result.rows);

        } catch (error) {

            console.error(
                'Collector health error:',
                error.message
            );

            return res.status(500).json({
                error: 'Unable to retrieve collector health'
            });
        }
    });

    return router;
}

module.exports = {
    createCollectorHealthRouter
};