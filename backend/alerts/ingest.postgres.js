const {
    publishRealtimeEvent
} = require('../devices/realtime-publisher');

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

const SEVERITY = {
    INFO: 0,
    UNKNOWN: 1,
    WARNING: 2,
    CRITICAL: 3
};

async function ingestAlert(pool, event, collector) {

    if (!collector || !collector.tenantId ||
        !collector.collectorId) {
        fail(401, 'Invalid collector');
    }

    if (!event || typeof event !== 'object') {
        fail(400, 'Invalid event');
    }

    const required = [
        'eventId', 'incidentId', 'collectorId',
        'deviceName', 'objectType', 'eventType',
        'currentState', 'severity'
    ];

    for (const field of required) {
        if (typeof event[field] !== 'string' ||
            !event[field].trim()) {
            fail(400, `Missing or invalid ${field}`);
        }
    }

    if (event.collectorId !== collector.collectorId) {
        fail(403, 'Collector mismatch');
    }

    if (event.stateType !== 'HARD') {
        fail(400, 'Only HARD events are accepted');
    }

    if (!['HOST', 'SERVICE'].includes(event.objectType)) {
        fail(400, 'Invalid object type');
    }

    if (!['PROBLEM', 'STATE_CHANGE', 'RECOVERY']
        .includes(event.eventType)) {
        fail(400, 'Invalid event type');
    }

    if (!Object.hasOwn(SEVERITY, event.severity)) {
        fail(400, 'Invalid severity');
    }

    const allowedStates = event.objectType === 'HOST'
        ? ['UP', 'DOWN', 'UNREACHABLE', 'UNKNOWN']
        : ['OK', 'WARNING', 'CRITICAL', 'UNKNOWN'];

    if (!allowedStates.includes(event.currentState)) {
        fail(400, 'Invalid monitoring state');
    }

    const healthyState =
        event.objectType === 'HOST' ? 'UP' : 'OK';

    if ((event.eventType === 'RECOVERY') !==
        (event.currentState === healthyState)) {
        fail(400, 'Event type and state mismatch');
    }

    if (event.objectType === 'SERVICE' &&
        (typeof event.serviceName !== 'string' ||
         !event.serviceName.trim())) {
        fail(400, 'Missing service name');
    }

    const timestamp = event.occurredAt ?? event.timestamp;

    if (typeof timestamp !== 'string' ||
        !/(Z|[+-]\d{2}:\d{2})$/i.test(timestamp) ||
        Number.isNaN(Date.parse(timestamp))) {
        fail(400, 'Invalid timestamp');
    }

    const occurredAt = new Date(timestamp);
    const tenantId = collector.tenantId;
    const collectorId = collector.collectorId;

    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // Prevent simultaneous processing of the same event.

        await client.query(`
            SELECT pg_advisory_xact_lock(
                hashtext($1), hashtext($2)
            )
        `, [
            `${tenantId}:${collectorId}`,
            event.eventId
        ]);

        const duplicate = await client.query(`
            SELECT id, incident_id
            FROM alerts
            WHERE tenant_id = $1
              AND collector_id = $2
              AND event_id = $3
        `, [tenantId, collectorId, event.eventId]);

        if (duplicate.rowCount) {
            await client.query('COMMIT');

            return {
                duplicate: true,
                alertId: duplicate.rows[0].id,
                incidentId: duplicate.rows[0].incident_id
            };
        }

        // Find and lock the registered device.

        const devices = await client.query(`
            SELECT * FROM devices
            WHERE tenant_id = $1
              AND collector_id = $2
              AND name = $3
            FOR UPDATE
        `, [tenantId, collectorId, event.deviceName]);

        if (!devices.rowCount) {
            fail(404, 'Device not found');
        }

        const device = devices.rows[0];

        let serviceId = null;

        if (event.objectType === 'SERVICE') {

            const services = await client.query(`
                SELECT id FROM services
                WHERE device_id = $1 AND name = $2
                FOR UPDATE
            `, [device.id, event.serviceName]);

            if (!services.rowCount) {
                fail(404, 'Service not found');
            }

            serviceId = services.rows[0].id;
        }

        // Reject out-of-order events.

        const latest = await client.query(`
            SELECT occurred_at FROM alerts
            WHERE device_id = $1
              AND object_type = $2
              AND service_id IS NOT DISTINCT FROM $3::integer
            ORDER BY occurred_at DESC, id DESC
            LIMIT 1
        `, [device.id, event.objectType, serviceId]);

        if (latest.rowCount &&
            occurredAt < latest.rows[0].occurred_at) {
            fail(409, 'Out-of-order event');
        }

        // Locate the original source problem.

        const source = await client.query(`
            SELECT a.incident_id,
                EXISTS (
                    SELECT 1 FROM alerts r
                    WHERE r.tenant_id = a.tenant_id
                      AND r.collector_id = a.collector_id
                      AND r.source_incident_id =
                          a.source_incident_id
                      AND r.device_id = a.device_id
                      AND r.object_type = a.object_type
                      AND r.service_id IS NOT DISTINCT
                          FROM a.service_id
                      AND r.event_type = 'RECOVERY'
                ) AS recovered
            FROM alerts a
            WHERE a.tenant_id = $1
              AND a.collector_id = $2
              AND a.source_incident_id = $3
              AND a.device_id = $4
              AND a.object_type = $5
              AND a.service_id IS NOT DISTINCT FROM $6::integer
              AND a.event_type = 'PROBLEM'
            LIMIT 1
        `, [
            tenantId, collectorId, event.incidentId,
            device.id, event.objectType, serviceId
        ]);

        let incidentId;

        if (event.eventType === 'PROBLEM') {

            if (source.rowCount) {
                fail(409, 'Source problem already exists');
            }

            // Rolling 15-minute grouping for the same device.

            const existing = await client.query(`
                SELECT id FROM incidents
                WHERE tenant_id = $1
                  AND device_id = $2
                  AND status <> 'RESOLVED'
                  AND last_event_at <= $3::timestamptz
                  AND last_event_at >=
                      $3::timestamptz - INTERVAL '15 minutes'
                ORDER BY last_event_at DESC, id DESC
                LIMIT 1
                FOR UPDATE
            `, [tenantId, device.id, occurredAt]);

            if (existing.rowCount) {
                incidentId = existing.rows[0].id;
            } else {

                const created = await client.query(`
                    INSERT INTO incidents (
                        tenant_id, device_id, title,
                        severity, status,
                        opened_at, last_event_at
                    )
                    VALUES (
                        $1, $2, $3, $4, 'OPEN', $5, $5
                    )
                    RETURNING id
                `, [
                    tenantId,
                    device.id,
                    `${device.name}: Monitoring problem`,
                    event.severity,
                    occurredAt
                ]);

                incidentId = created.rows[0].id;
            }

        } else {

            if (!source.rowCount || source.rows[0].recovered) {
                fail(409, 'No active source problem');
            }

            incidentId = source.rows[0].incident_id;
        }

        // Store the alert.

        const alert = await client.query(`
            INSERT INTO alerts (
                tenant_id, collector_id, event_id,
                source_incident_id, device_id, service_id,
                incident_id, object_type, event_type,
                severity, previous_state, current_state,
                plugin_output, occurred_at, raw_payload
            )
            VALUES (
                $1,$2,$3,$4,$5,$6,$7,$8,
                $9,$10,$11,$12,$13,$14,$15::jsonb
            )
            RETURNING id
        `, [
            tenantId,
            collectorId,
            event.eventId,
            event.incidentId,
            device.id,
            serviceId,
            incidentId,
            event.objectType,
            event.eventType,
            event.severity,
            event.previousState ?? null,
            event.currentState,
            event.pluginOutput ?? null,
            occurredAt,
            JSON.stringify(event)
        ]);

        // Update monitoring status.

        if (event.objectType === 'HOST') {

            await client.query(`
                UPDATE devices
                SET status = $1,
                    last_checked_at = $2,
                    updated_at = NOW()
                WHERE id = $3
            `, [
                event.currentState,
                occurredAt,
                device.id
            ]);

        } else {

            await client.query(`
                UPDATE services
                SET status = $1,
                    plugin_output = $2,
                    last_checked_at = $3,
                    updated_at = NOW()
                WHERE id = $4
            `, [
                event.currentState,
                event.pluginOutput ?? null,
                occurredAt,
                serviceId
            ]);
        }

        // Retain the highest incident severity.

        const incident = await client.query(`
            SELECT severity FROM incidents WHERE id = $1
        `, [incidentId]);

        const previousSeverity = incident.rows[0].severity;

        const severity =
            SEVERITY[event.severity] > SEVERITY[previousSeverity]
                ? event.severity
                : previousSeverity;

        await client.query(`
            UPDATE incidents
            SET severity = $1,
                last_event_at = GREATEST(last_event_at, $2)
            WHERE id = $3
        `, [severity, occurredAt, incidentId]);

        // Resolve only when all associated problems recover.

        if (event.eventType === 'RECOVERY') {

            const remaining = await client.query(`
                SELECT COUNT(*)::integer AS count
                FROM alerts p
                WHERE p.incident_id = $1
                  AND p.event_type = 'PROBLEM'
                  AND NOT EXISTS (
                    SELECT 1 FROM alerts r
                    WHERE r.incident_id = p.incident_id
                      AND r.collector_id = p.collector_id
                      AND r.source_incident_id =
                          p.source_incident_id
                      AND r.device_id = p.device_id
                      AND r.object_type = p.object_type
                      AND r.service_id IS NOT DISTINCT
                          FROM p.service_id
                      AND r.event_type = 'RECOVERY'
                )
            `, [incidentId]);

            if (remaining.rows[0].count === 0) {

                await client.query(`
                    UPDATE incidents
                    SET status = 'RESOLVED',
                        resolved_at = last_event_at
                    WHERE id = $1
                `, [incidentId]);
            }
        }

        const finalIncident = await client.query(`
    SELECT status FROM incidents WHERE id = $1
`, [incidentId]);

await publishRealtimeEvent(
    client,
    tenantId,
    'alert.new',
    {
        alertId: alert.rows[0].id,
        incidentId,
        incidentStatus: finalIncident.rows[0].status,
        collectorId,
        deviceId: device.id,
        deviceName: device.name,
        serviceId,
        serviceName: event.serviceName ?? null,
        objectType: event.objectType,
        eventType: event.eventType,
        severity: event.severity,
        currentState: event.currentState,
        occurredAt: occurredAt.toISOString()
    }
);

await client.query('COMMIT');

        return {
            duplicate: false,
            alertId: alert.rows[0].id,
            incidentId,
            incidentStatus: finalIncident.rows[0].status
        };

    } catch (error) {

        await client.query('ROLLBACK');
        throw error;

    } finally {

        client.release();
    }
}

module.exports = { ingestAlert };