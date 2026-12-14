function startCollectorHealthWatcher(pool, io) {

    const previousStates = new Map();

    let running = false;

    async function checkHealth() {

        if (running) return;

        running = true;

        try {

            const result = await pool.query(`
                WITH collectors AS (
                    SELECT DISTINCT tenant_id, collector_id
                    FROM devices

                    UNION

                    SELECT tenant_id, collector_id
                    FROM collector_heartbeat
                )
                SELECT
                    c.tenant_id,
                    c.collector_id,
                    h.last_seen_at,

                    CASE
                        WHEN h.last_seen_at IS NULL
                            THEN 'UNKNOWN'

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
                    ON h.tenant_id = c.tenant_id
                    AND h.collector_id = c.collector_id
            `);

            const activeKeys = new Set();

            for (const row of result.rows) {

                const key = JSON.stringify([
                    row.tenant_id,
                    row.collector_id
                ]);

                activeKeys.add(key);

                const previous = previousStates.get(key);

                if (previous !== undefined &&
                    previous !== row.status) {

                    const data = {
                        collectorId: row.collector_id,
                        previousStatus: previous,
                        currentStatus: row.status,
                        lastSeenAt: row.last_seen_at,
                        detectedAt: new Date().toISOString()
                    };

                    io.to(`tenant:${row.tenant_id}`)
                        .emit('collector.status_changed', data);

                    console.log(
                        'Collector status changed:', data
                    );
                }

                previousStates.set(key, row.status);
            }

            for (const key of previousStates.keys()) {
                if (!activeKeys.has(key)) {
                    previousStates.delete(key);
                }
            }

        } catch (error) {

            console.error(
                'Collector health watcher:',
                error.message
            );

        } finally {

            running = false;
        }
    }

    checkHealth();

    const timer = setInterval(checkHealth, 5000);

    return () => clearInterval(timer);
}

module.exports = { startCollectorHealthWatcher };