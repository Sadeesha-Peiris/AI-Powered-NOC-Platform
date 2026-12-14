const {
    CHANNEL,
    ALLOWED_EVENTS
} = require('./realtime-publisher');

function startRealtimeListener(pool, io) {

    async function connect() {

        let client;
        let disconnected = false;

        function reconnect(error) {

            if (disconnected) return;

            disconnected = true;

            console.error(
                'Realtime listener disconnected:',
                error?.message || 'Connection closed'
            );

            if (client) {
                client.release(true);
            }

            setTimeout(connect, 5000);
        }

        try {

            client = await pool.connect();

            client.on('error', reconnect);
            client.on('end', reconnect);

            client.on('notification', message => {

                if (disconnected ||
                    message.channel !== CHANNEL) return;

                try {

                    const payload = JSON.parse(
                        message.payload
                    );

                    if (!Number.isSafeInteger(
                        payload.tenantId
                    ) || payload.tenantId < 1 ||
                        !ALLOWED_EVENTS.has(payload.event)) {
                        return;
                    }

                    io.to(`tenant:${payload.tenantId}`)
                        .emit(payload.event, payload.data);

                    console.log(
                        'Realtime event:', payload.event
                    );

                } catch (error) {
                    console.error(
                        'Invalid realtime message:',
                        error.message
                    );
                }
            });

            await client.query(`LISTEN ${CHANNEL}`);

            if (!disconnected) {
                console.log('PostgreSQL realtime listener ready');
            }

        } catch (error) {
            reconnect(error);
        }
    }

    connect();
}

module.exports = { startRealtimeListener };