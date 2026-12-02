const GROUP_WINDOW = 15 * 60 * 1000;

function fail(status, message) {
    const error = new Error(message);
    error.status = status;
    throw error;
}

function validText(value) {
    return typeof value === 'string'
        && value.trim().length > 0
        && value.length <= 250;
}

function ingestAlert(db, event, collector) {

    // Validate collector identity

    if (!collector
        || !Number.isSafeInteger(collector.tenantId)
        || collector.tenantId < 1
        || !validText(collector.collectorId)) {
        fail(401, 'Collector authentication required');
    }

    const tenantId = collector.tenantId;

    // Validate normalized alert

    if (!event || typeof event !== 'object') {
        fail(400, 'Invalid alert payload');
    }

    const required = [
        'eventId',
        'incidentId',
        'collectorId',
        'deviceName',
        'objectType',
        'eventType',
        'currentState',
        'severity'
    ];

    for (const field of required) {
        if (!validText(event[field])) {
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

    if (!['INFO', 'WARNING', 'CRITICAL', 'UNKNOWN']
        .includes(event.severity)) {
        fail(400, 'Invalid severity');
    }

    const states = event.objectType === 'HOST'
        ? ['UP', 'DOWN', 'UNREACHABLE']
        : ['OK', 'WARNING', 'CRITICAL', 'UNKNOWN'];

    if (!states.includes(event.currentState)) {
        fail(400, 'Invalid current state');
    }

    const healthy = ['UP', 'OK']
        .includes(event.currentState);

    if (healthy !== (event.eventType === 'RECOVERY')) {
        fail(400, 'Event type and state mismatch');
    }

    const timestamp = event.occurredAt ?? event.timestamp;

    if (typeof timestamp !== 'string'
        || !/(Z|[+-]\d{2}:\d{2})$/.test(timestamp)
        || !Number.isFinite(Date.parse(timestamp))) {
        fail(400, 'Invalid event timestamp');
    }

    const occurredAt = new Date(timestamp).toISOString();

    db.exec('BEGIN IMMEDIATE');

    try {

        // Prevent duplicate events

        const existing = db.prepare(`
            SELECT id, incident_id
            FROM alerts
            WHERE tenant_id = ?
              AND collector_id = ?
              AND event_id = ?
        `).get(
            tenantId,
            event.collectorId,
            event.eventId
        );

        if (existing) {
            db.exec('COMMIT');

            return {
                duplicate: true,
                alertId: existing.id,
                incidentId: existing.incident_id
            };
        }

        // Identify registered device

        const device = db.prepare(`
            SELECT * FROM devices
            WHERE tenant_id = ?
              AND collector_id = ?
              AND name = ?
        `).get(
            tenantId,
            event.collectorId,
            event.deviceName
        );

        if (!device) {
            fail(404, 'Monitored device not registered');
        }

        let service = null;

        // Identify registered service

        if (event.objectType === 'SERVICE') {

            if (!validText(event.serviceName)) {
                fail(400, 'Invalid service name');
            }

            service = db.prepare(`
                SELECT * FROM services
                WHERE device_id = ? AND name = ?
            `).get(device.id, event.serviceName);

            if (!service) {
                fail(404, 'Monitored service not registered');
            }
        }

        const serviceId = service?.id ?? null;

        // Reject older events for the same monitored object

        const latest = db.prepare(`
            SELECT occurred_at FROM alerts
            WHERE tenant_id = ?
              AND device_id = ?
              AND object_type = ?
              AND service_id IS ?
            ORDER BY occurred_at DESC, id DESC
            LIMIT 1
        `).get(
            tenantId,
            device.id,
            event.objectType,
            serviceId
        );

        if (latest && occurredAt < latest.occurred_at) {
            fail(409, 'Out-of-order event');
        }

        // Locate the original monitoring incident

        const original = db.prepare(`
            SELECT incident_id, event_type
            FROM alerts
            WHERE tenant_id = ?
              AND collector_id = ?
              AND source_incident_id = ?
              AND device_id = ?
              AND service_id IS ?
              AND object_type = ?
            ORDER BY occurred_at DESC, id DESC
            LIMIT 1
        `).get(
            tenantId,
            event.collectorId,
            event.incidentId,
            device.id,
            serviceId,
            event.objectType
        );

        let incidentId;

        if (event.eventType === 'PROBLEM') {

            if (original) {
                fail(409, 'Source incident already exists');
            }

            const windowStart = new Date(
                Date.parse(occurredAt) - GROUP_WINDOW
            ).toISOString();

            // Group related device failures

            const related = db.prepare(`
                SELECT id FROM incidents
                WHERE tenant_id = ?
                  AND device_id = ?
                  AND status != 'RESOLVED'
                  AND last_event_at >= ?
                  AND last_event_at <= ?
                ORDER BY last_event_at DESC
                LIMIT 1
            `).get(
                tenantId,
                device.id,
                windowStart,
                occurredAt
            );

            if (related) {
                incidentId = related.id;
            } else {

                const result = db.prepare(`
                    INSERT INTO incidents
                    (
                        tenant_id, device_id, title,
                        severity, status,
                        opened_at, last_event_at
                    )
                    VALUES (?, ?, ?, ?, 'OPEN', ?, ?)
                `).run(
                    tenantId,
                    device.id,
                    `${device.name} monitoring incident`,
                    event.severity,
                    occurredAt,
                    occurredAt
                );

                incidentId = result.lastInsertRowid;
            }

        } else {

            // Recovery and state change must match
            // an existing unresolved source incident

            if (!original
                || original.event_type === 'RECOVERY') {
                fail(409, 'Matching active problem not found');
            }

            incidentId = original.incident_id;
        }

        // Store alert

        const result = db.prepare(`
            INSERT INTO alerts (
                tenant_id,
                collector_id,
                event_id,
                source_incident_id,
                device_id,
                service_id,
                incident_id,
                object_type,
                event_type,
                severity,
                previous_state,
                current_state,
                plugin_output,
                occurred_at,
                raw_payload
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            tenantId,
            event.collectorId,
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
        );

        // Update current monitoring status

        if (service) {

            db.prepare(`
                UPDATE services
                SET status = ?,
                    plugin_output = ?,
                    last_checked_at = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(
                event.currentState,
                event.pluginOutput ?? null,
                occurredAt,
                service.id
            );

        } else {

            db.prepare(`
                UPDATE devices
                SET status = ?,
                    last_checked_at = ?,
                    updated_at = CURRENT_TIMESTAMP
                WHERE id = ?
            `).run(
                event.currentState,
                occurredAt,
                device.id
            );
        }

        // Check unresolved problems in the incident

        const active = db.prepare(`
            SELECT COUNT(*) AS count
            FROM alerts AS problem
            WHERE problem.incident_id = ?
              AND problem.event_type = 'PROBLEM'
              AND NOT EXISTS (
                  SELECT 1 FROM alerts AS recovery
                  WHERE recovery.incident_id =
                        problem.incident_id
                    AND recovery.collector_id =
                        problem.collector_id
                    AND recovery.source_incident_id =
                        problem.source_incident_id
                    AND recovery.device_id =
                        problem.device_id
                    AND recovery.service_id IS
                        problem.service_id
                    AND recovery.object_type =
                        problem.object_type
                    AND recovery.event_type = 'RECOVERY'
              )
        `).get(incidentId);

        if (active.count === 0) {

            db.prepare(`
                UPDATE incidents
                SET status = 'RESOLVED',
                    resolved_at = MAX(last_event_at, ?),
                    last_event_at = MAX(last_event_at, ?)
                WHERE id = ?
            `).run(
                occurredAt,
                occurredAt,
                incidentId
            );

        } else {

            db.prepare(`
                UPDATE incidents
                SET last_event_at = MAX(last_event_at, ?),
                    severity = CASE
                        WHEN severity = 'CRITICAL'
                          OR ? = 'CRITICAL'
                        THEN 'CRITICAL'
                        WHEN severity = 'WARNING'
                          OR ? = 'WARNING'
                        THEN 'WARNING'
                        ELSE severity
                    END
                WHERE id = ?
            `).run(
                occurredAt,
                event.severity,
                event.severity,
                incidentId
            );
        }

        const incident = db.prepare(`
            SELECT * FROM incidents WHERE id = ?
        `).get(incidentId);

        db.exec('COMMIT');

        return {
            duplicate: false,
            alertId: result.lastInsertRowid,
            incidentId,
            incidentStatus: incident.status,
            activeProblems: active.count
        };

    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

module.exports = { ingestAlert };