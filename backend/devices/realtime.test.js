const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { once } = require('node:events');
const path = require('node:path');
const { Pool } = require('pg');
const { io } = require('socket.io-client');

require('dotenv').config({
    path: path.join(__dirname, '.env')
});

const {
    createRealtimeServer
} = require('./realtime');

const {
    CHANNEL,
    publishRealtimeEvent
} = require('./realtime-publisher');

test('Realtime integration tests', async t => {

    const pool = new Pool({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 5432),
        database: 'noc_platform_test',
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD
    });

    let server;
    let socketServer;
    let socket;
    let listener;

    const received = [];

    try {

        const database = await pool.query(
            'SELECT current_database() AS name'
        );

        assert.equal(
            database.rows[0].name,
            'noc_platform_test'
        );

        server = createServer();
        socketServer = createRealtimeServer(server);

        await new Promise(resolve => {
            server.listen(0, '127.0.0.1', resolve);
        });

        const address =
            `http://127.0.0.1:${server.address().port}`;

        socket = io(address, {
            autoConnect: false,
            reconnection: false,
            timeout: 3000
        });

        socket.onAny((event, data) => {
            received.push({ event, data });
        });

        async function waitForEvent(event, action) {

            const controller = new AbortController();

            const timer = setTimeout(
                () => controller.abort(),
                3000
            );

            const waiting = once(socket, event, {
                signal: controller.signal
            });

            try {
                const [result] = await Promise.all([
                    waiting,
                    Promise.resolve().then(action)
                ]);

                return result[0];

            } finally {
                clearTimeout(timer);
                controller.abort();
            }
        }

        await t.test('Socket.IO connection', async () => {

            const result = await waitForEvent(
                'connection.ready',
                () => socket.connect()
            );

            assert.equal(result.status, 'CONNECTED');
        });

        listener = await pool.connect();

        listener.on('notification', message => {

            if (message.channel !== CHANNEL) return;

            const payload = JSON.parse(message.payload);

            socketServer
                .to(`tenant:${payload.tenantId}`)
                .emit(payload.event, payload.data);
        });

        await listener.query(`LISTEN ${CHANNEL}`);

        const events = [
            'alert.new',
            'device.status_changed',
            'service.status_changed',
            'collector.status_changed'
        ];

        for (const event of events) {

            await t.test(`Delivery: ${event}`, async () => {

                const data = {
                    test: true,
                    event
                };

                const result = await waitForEvent(
                    event,
                    () => publishRealtimeEvent(
                        pool, 1, event, data
                    )
                );

                assert.deepEqual(result, data);
            });
        }

        await t.test('Reject unsupported event', async () => {

            await assert.rejects(
                publishRealtimeEvent(
                    pool, 1, 'invalid.event', {}
                ),
                /Invalid realtime event/
            );
        });

        await t.test('Tenant room isolation', async () => {

            const count = received.length;

            await publishRealtimeEvent(
                pool, 99999, 'alert.new', {
                    isolated: true
                }
            );

            await new Promise(resolve =>
                setTimeout(resolve, 300)
            );

            assert.equal(received.length, count);
        });

        await t.test(
            'Rollback prevents event delivery',
            async () => {

                const count = received.length;
                const client = await pool.connect();

                try {

                    await client.query('BEGIN');

                    await publishRealtimeEvent(
                        client, 1, 'alert.new', {
                            rollback: true
                        }
                    );

                    await client.query('ROLLBACK');

                } finally {
                    client.release();
                }

                await new Promise(resolve =>
                    setTimeout(resolve, 300)
                );

                assert.equal(received.length, count);
            }
        );

    } finally {

        if (socket) socket.disconnect();

        if (listener) {
            listener.release(true);
        }

        if (socketServer) {
            await new Promise(resolve =>
                socketServer.close(resolve)
            );
        } else if (server?.listening) {
            await new Promise(resolve =>
                server.close(resolve)
            );
        }

        await pool.end();
    }
});