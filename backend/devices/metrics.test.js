const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');

const {
    createMetricsClient
} = require('./metrics-client');

const {
    createDeviceMetricsRouter
} = require('./metrics-routes');

const device = {
    id: 3,
    tenant_id: 1,
    collector_id: 'nocserver',
    name: 'localhost'
};

const instance = '192.168.56.101:19999';

function sample(name, value, dimension) {
    return {
        metric: {
            __name__: name,
            instance,
            ...(dimension ? { dimension } : {})
        },
        value: [1700000000, String(value)]
    };
}

const healthy = [sample('up', 1)];

const telemetry = [
    sample('netdata_system_cpu_percentage_average', 80, 'idle'),

    sample('netdata_system_ram_MiB_average', 512, 'used'),
    sample('netdata_system_ram_MiB_average', 1024, 'free'),
    sample('netdata_system_ram_MiB_average', 256, 'cached'),
    sample('netdata_system_ram_MiB_average', 256, 'buffers'),

    sample('netdata_system_uptime_seconds_average', 3600),

    sample('netdata_system_io_KiB_persec_average', 12.5, 'reads'),
    sample('netdata_system_io_KiB_persec_average', -6.75, 'writes'),

    sample('netdata_system_net_kilobits_persec_average', 8.5, 'received'),
    sample('netdata_system_net_kilobits_persec_average', -3.2, 'sent')
];

function mockClient(vectors) {

    const queries = [];
    let index = 0;

    const client = createMetricsClient({

        fetchImpl: async url => {

            queries.push(url.searchParams.get('query'));

            const vector = vectors[index++];

            if (vector instanceof Error) {
                throw vector;
            }

            assert.ok(vector !== undefined);

            return {
                ok: true,
                json: async () => ({
                    status: 'success',
                    data: {
                        resultType: 'vector',
                        result: vector
                    }
                })
            };
        }
    });

    return { client, queries };
}

// Metrics client tests

test('retrieves and calculates all performance metrics', async () => {

    const { client } = mockClient([healthy, telemetry]);

    const result = await client.getDeviceMetrics(device);

    assert.equal(result.data_status, 'LIVE');

    assert.deepEqual(result.metrics, {
        cpu_percent: 20,
        memory_percent: 25,
        uptime_seconds: 3600,
        disk_read_kib_per_sec: 12.5,
        disk_write_kib_per_sec: 6.75,
        network_received_kilobits_per_sec: 8.5,
        network_sent_kilobits_per_sec: 3.2
    });
});

test('queries include tenant, collector and device identity', async () => {

    const { client, queries } = mockClient([
        healthy,
        telemetry
    ]);

    await client.getDeviceMetrics(device);

    for (const query of queries) {
        assert.ok(query.includes('tenant_id="1"'));
        assert.ok(query.includes('collector_id="nocserver"'));
        assert.ok(query.includes('device="localhost"'));
    }

    assert.ok(queries[1].includes(`instance="${instance}"`));
});

test('safely escapes device identity in PromQL', async () => {

    const { client, queries } = mockClient([healthy, telemetry]);

    const name = 'example"device';

    await client.getDeviceMetrics({
        ...device,
        name
    });

    assert.ok(
        queries[0].includes(`device=${JSON.stringify(name)}`)
    );
});

test('rejects invalid tenant identity', async () => {

    const { client } = mockClient([]);

    await assert.rejects(
        client.getDeviceMetrics({
            ...device,
            tenant_id: 0
        }),
        /Invalid device identity/
    );
});

test('returns unavailable when no target exists', async () => {

    const { client } = mockClient([[]]);

    const result = await client.getDeviceMetrics(device);

    assert.equal(result.data_status, 'UNAVAILABLE');
    assert.equal(result.metrics.cpu_percent, null);
});

test('returns offline when target scrape fails', async () => {

    const { client } = mockClient([[sample('up', 0)]]);

    const result = await client.getDeviceMetrics(device);

    assert.equal(result.data_status, 'OFFLINE');
    assert.equal(result.metrics.memory_percent, null);
});

test('returns no data when metrics are missing', async () => {

    const { client } = mockClient([healthy, []]);

    const result = await client.getDeviceMetrics(device);

    assert.equal(result.data_status, 'NO_DATA');

    assert.ok(
        Object.values(result.metrics).every(value => value === null)
    );
});

test('returns partial metrics without inventing missing values', async () => {

    const { client } = mockClient([
        healthy,
        [telemetry[0]]
    ]);

    const result = await client.getDeviceMetrics(device);

    assert.equal(result.data_status, 'PARTIAL');
    assert.equal(result.metrics.cpu_percent, 20);
    assert.equal(result.metrics.memory_percent, null);
});

test('rejects ambiguous targets', async () => {

    const { client } = mockClient([
        [sample('up', 1), sample('up', 1)]
    ]);

    await assert.rejects(
        client.getDeviceMetrics(device),
        /Ambiguous Netdata target/
    );
});

test('incomplete RAM measurements do not produce false utilization', async () => {

    const { client } = mockClient([
        healthy,
        telemetry.filter(item =>
            item.metric.dimension !== 'free'
        )
    ]);

    const result = await client.getDeviceMetrics(device);

    assert.equal(result.data_status, 'PARTIAL');
    assert.equal(result.metrics.memory_percent, null);
});

test('propagates Prometheus connection failures', async () => {

    const { client } = mockClient([
        new Error('Connection failed')
    ]);

    await assert.rejects(
        client.getDeviceMetrics(device),
        /Connection failed/
    );
});

// API router test helper

async function requestRoute(t, {
    user = { tenantId: 1 },
    pool,
    client,
    path = '/api/devices/3/metrics'
}) {

    const app = express();

    app.use((req, res, next) => {
        req.user = user;
        next();
    });

    app.use(
        '/api/devices',
        createDeviceMetricsRouter(pool, client)
    );

    const server = app.listen(0, '127.0.0.1');

    t.after(() => new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
    }));

    await once(server, 'listening');

    const response = await fetch(
        `http://127.0.0.1:${server.address().port}${path}`
    );

    return {
        status: response.status,
        body: await response.json()
    };
}

const metricsResult = {
    source: 'netdata',
    data_status: 'LIVE',
    metrics: {
        cpu_percent: 20
    }
};

const client = {
    getDeviceMetrics: async () => metricsResult
};

// API router tests

test('API retrieves only a device belonging to the user tenant', async t => {

    const response = await requestRoute(t, {

        pool: {
            query: async (sql, parameters) => {

                assert.match(sql, /tenant_id\s*=\s*\$2/);
                assert.deepEqual(parameters, [3, 1]);

                return { rows: [device] };
            }
        },

        client
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.device_id, 3);
    assert.equal(response.body.metrics.cpu_percent, 20);
});

test('API rejects missing authentication', async t => {

    const response = await requestRoute(t, {
        user: null,
        pool: {},
        client
    });

    assert.equal(response.status, 401);
});

test('API rejects invalid device ID', async t => {

    const response = await requestRoute(t, {
        path: '/api/devices/invalid/metrics',
        pool: {},
        client
    });

    assert.equal(response.status, 400);
});

test('API prevents access to another tenant device', async t => {

    const response = await requestRoute(t, {

        user: { tenantId: 2 },

        pool: {
            query: async (sql, parameters) => {

                assert.deepEqual(parameters, [3, 2]);

                return { rows: [] };
            }
        },

        client: {
            getDeviceMetrics: async () => {
                assert.fail('Metrics client must not be called');
            }
        }
    });

    assert.equal(response.status, 404);
});

test('API returns 500 for database failure', async t => {

    const response = await requestRoute(t, {

        pool: {
            query: async () => {
                throw new Error('Database unavailable');
            }
        },

        client
    });

    assert.equal(response.status, 500);
});

test('API returns 503 instead of simulated telemetry', async t => {

    const response = await requestRoute(t, {

        pool: {
            query: async () => ({ rows: [device] })
        },

        client: {
            getDeviceMetrics: async () => {
                throw new Error('Prometheus unavailable');
            }
        }
    });

    assert.equal(response.status, 503);
    assert.equal(response.body.data_status, 'UNAVAILABLE');
});