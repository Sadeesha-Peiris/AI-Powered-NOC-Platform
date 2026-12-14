const CHANNEL = 'noc_realtime_events';

const ALLOWED_EVENTS = new Set([
    'alert.new',
    'device.status_changed',
    'service.status_changed',
    'collector.status_changed'
]);

async function publishRealtimeEvent(
    client, tenantId, event, data
) {
    if (!ALLOWED_EVENTS.has(event)) {
        throw new Error('Invalid realtime event');
    }

    const payload = JSON.stringify({
        tenantId,
        event,
        data,
        timestamp: new Date().toISOString()
    });

    await client.query(
        'SELECT pg_notify($1, $2)',
        [CHANNEL, payload]
    );
}

module.exports = {
    CHANNEL,
    ALLOWED_EVENTS,
    publishRealtimeEvent
};