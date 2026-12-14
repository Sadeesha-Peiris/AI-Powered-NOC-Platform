const { autoOnboard } = require('./auto-onboarding');
const { lockInventory } = require('./inventory-lock');

const {
    publishRealtimeEvent
} = require('./realtime-publisher');

const express = require('express');

const HOST_STATES = [
    'UP', 'DOWN', 'UNREACHABLE',
    'PENDING', 'UNKNOWN'
];

const SERVICE_STATES = [
    'OK', 'WARNING', 'CRITICAL',
    'UNKNOWN', 'PENDING'
];

function validDate(value) {
    return typeof value === 'string' &&
        Number.isFinite(Date.parse(value));
}

function validOptionalDate(value) {
    return value === null || validDate(value);
}

function validRecord(record, isService = false) {

    if (!record || typeof record !== 'object') {
        return false;
    }

    const states = isService
        ? SERVICE_STATES
        : HOST_STATES;

    return (
        typeof record.hostName === 'string' &&
        record.hostName.length > 0 &&

        (!isService || (
            typeof record.serviceName === 'string' &&
            record.serviceName.length > 0
        )) &&

        states.includes(record.status) &&

        typeof record.hasBeenChecked === 'boolean' &&

        [null, 'SOFT', 'HARD'].includes(record.stateType) &&

        Number.isInteger(record.currentAttempt) &&
        record.currentAttempt >= 0 &&
        record.currentAttempt <= 2147483647 &&

        Number.isInteger(record.maxAttempts) &&
        record.maxAttempts >= 0 &&
        record.maxAttempts <= 2147483647 &&

        validOptionalDate(record.lastCheck) &&
        validOptionalDate(record.nextCheck) &&

        typeof record.pluginOutput === 'string' &&

        Number.isFinite(record.latency) &&
        record.latency >= 0 &&

        Number.isFinite(record.executionTime) &&
        record.executionTime >= 0
    );
}

async function upsertStatus(
    client, isService, id, record, collectedAt
) {

    const table = isService
        ? 'service_live_status'
        : 'device_live_status';

    const idColumn = isService
        ? 'service_id'
        : 'device_id';


    const previous = await client.query(`
    SELECT status
    FROM ${table}
    WHERE ${idColumn} = $1
    FOR UPDATE
`, [id]);

    const updated = await client.query(`
    INSERT INTO ${table} (
            ${idColumn},
            status,
            has_been_checked,
            state_type,
            current_attempt,
            max_attempts,
            last_check,
            next_check,
            plugin_output,
            latency,
            execution_time,
            collected_at,
            received_at
        )
        VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10, $11, $12, NOW()
        )
        ON CONFLICT (${idColumn})
        DO UPDATE SET
            status = EXCLUDED.status,
            has_been_checked = EXCLUDED.has_been_checked,
            state_type = EXCLUDED.state_type,
            current_attempt = EXCLUDED.current_attempt,
            max_attempts = EXCLUDED.max_attempts,
            last_check = EXCLUDED.last_check,
            next_check = EXCLUDED.next_check,
            plugin_output = EXCLUDED.plugin_output,
            latency = EXCLUDED.latency,
            execution_time = EXCLUDED.execution_time,
            collected_at = EXCLUDED.collected_at,
            received_at = NOW()
        WHERE EXCLUDED.collected_at > ${table}.collected_at
RETURNING status
    `, [
        id,
        record.status,
        record.hasBeenChecked,
        record.stateType,
        record.currentAttempt,
        record.maxAttempts,
        record.lastCheck,
        record.nextCheck,
        record.pluginOutput,
        record.latency,
        record.executionTime,
        collectedAt
    ]);

return {
    changed: updated.rowCount > 0 &&
        previous.rows[0]?.status !== record.status,

    previousStatus: previous.rows[0]?.status ?? null,

    currentStatus: record.status
};
}

function createStatusRouter(pool) {

    const router = express.Router();

    router.post('/status', async (req, res) => {

        const collector = req.collector;

        if (!collector) {
            return res.status(401).json({
                error: 'Collector authentication required'
            });
        }

        const { tenantId, collectorId } = collector;

        const data = req.body;

        if (
            !data ||
            data.schemaVersion !== 1 ||
            data.collectorId !== collectorId ||
            !validDate(data.collectedAt) ||
            Date.parse(data.collectedAt) > Date.now() + 60000 ||
            !Array.isArray(data.hosts) ||
            !Array.isArray(data.services) ||
            data.hosts.length === 0 ||
            data.hosts.length > 5000 ||
            data.services.length > 20000 ||
            !data.hosts.every(r => validRecord(r)) ||
            !data.services.every(r => validRecord(r, true))
        ) {
            return res.status(400).json({
                error: 'Invalid status snapshot'
            });
        }

        const hostNames = new Set(
            data.hosts.map(r => r.hostName)
        );

        const serviceNames = new Set(
            data.services.map(r =>
                JSON.stringify([r.hostName, r.serviceName])
            )
        );

        if (
            hostNames.size !== data.hosts.length ||
            serviceNames.size !== data.services.length ||
            data.services.some(r => !hostNames.has(r.hostName))
        ) {
            return res.status(400).json({
                error: 'Duplicate or inconsistent status records'
            });
        }

        let client;

        try {

            client = await pool.connect();

            await client.query('BEGIN');
	    await lockInventory(client, tenantId);

            const heartbeat = await client.query(`
                INSERT INTO collector_heartbeat (
                    tenant_id,
                    collector_id,
                    last_seen_at,
                    last_collected_at,
                    host_count,
                    service_count
                )
                VALUES ($1, $2, NOW(), $3, $4, $5)

                ON CONFLICT (tenant_id, collector_id)
                DO UPDATE SET
                    last_seen_at = NOW(),
                    last_collected_at =
                        EXCLUDED.last_collected_at,
                    host_count = EXCLUDED.host_count,
                    service_count = EXCLUDED.service_count

                WHERE EXCLUDED.last_collected_at >
                    collector_heartbeat.last_collected_at

                RETURNING collector_id
            `, [
                tenantId,
                collectorId,
                data.collectedAt,
                data.hosts.length,
                data.services.length
            ]);

            if (heartbeat.rowCount === 0) {

                await client.query('ROLLBACK');

                return res.json({
                    success: true,
                    ignored: true,
                    reason: 'Duplicate or older snapshot'
                });
            }

            let matchedHosts = 0;
            let matchedServices = 0;

	    const onboarding = await autoOnboard(
    client,
    tenantId,
    collectorId,
    data
);

            const unmatchedHosts = [];
            const unmatchedServices = [];

            for (const host of data.hosts) {

                const result = await client.query(`
                    SELECT id
                    FROM devices
                    WHERE tenant_id = $1
                      AND collector_id = $2
                      AND name = $3
                `, [
                    tenantId,
                    collectorId,
                    host.hostName
                ]);

                if (!result.rowCount) {
                    unmatchedHosts.push(host.hostName);
                    continue;
                }

                const change = await upsertStatus(
    client,
    false,
    result.rows[0].id,
    host,
    data.collectedAt
);

if (change.changed) {
    await publishRealtimeEvent(
        client,
        tenantId,
        'device.status_changed',
        {
            collectorId,
            deviceId: result.rows[0].id,
            deviceName: host.hostName,
            previousStatus: change.previousStatus,
            currentStatus: change.currentStatus,
            collectedAt: data.collectedAt
        }
    );
}

                matchedHosts++;
            }

            for (const service of data.services) {

                const result = await client.query(`
                    SELECT s.id
                    FROM services s
                    JOIN devices d
                      ON d.id = s.device_id
                    WHERE d.tenant_id = $1
                      AND d.collector_id = $2
                      AND d.name = $3
                      AND s.name = $4
                `, [
                    tenantId,
                    collectorId,
                    service.hostName,
                    service.serviceName
                ]);

                if (!result.rowCount) {

                    unmatchedServices.push({
                        hostName: service.hostName,
                        serviceName: service.serviceName
                    });

                    continue;
                }

               const change = await upsertStatus(
    client,
    true,
    result.rows[0].id,
    service,
    data.collectedAt
);

if (change.changed) {
    await publishRealtimeEvent(
        client,
        tenantId,
        'service.status_changed',
        {
            collectorId,
            serviceId: result.rows[0].id,
            deviceName: service.hostName,
            serviceName: service.serviceName,
            previousStatus: change.previousStatus,
            currentStatus: change.currentStatus,
            collectedAt: data.collectedAt
        }
    );
}

                matchedServices++;
            }

            await client.query(`
                UPDATE collector_heartbeat
                SET matched_host_count = $3,
                    matched_service_count = $4
                WHERE tenant_id = $1
                  AND collector_id = $2
            `, [
                tenantId,
                collectorId,
                matchedHosts,
                matchedServices
            ]);

            await client.query('COMMIT');

           return res.json({
    success: true,
    matchedHosts,
    matchedServices,
    unmatchedHosts,
    unmatchedServices,
    createdDevices: onboarding.createdDevices,
    createdServices: onboarding.createdServices
});

        } catch (error) {

            if (client) {
                await client.query('ROLLBACK').catch(() => {});
            }

            console.error('Status ingestion failed:', error.message);

            return res.status(error.status === 400 ? 400 : 500).json({
    error: error.status === 400
        ? error.message
        : 'Status ingestion failed'
});

        } finally {

            if (client) {
                client.release();
            }
        }
    });

    return router;
}

module.exports = { createStatusRouter };