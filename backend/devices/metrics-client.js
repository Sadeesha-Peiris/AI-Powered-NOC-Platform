const METRICS = {
    cpu: 'netdata_system_cpu_percentage_average',
    ram: 'netdata_system_ram_MiB_average',
    uptime: 'netdata_system_uptime_seconds_average',
    disk: 'netdata_system_io_KiB_persec_average',
    network: 'netdata_system_net_kilobits_persec_average'
};

function emptyMetrics() {
    return {
        cpu_percent: null,
        memory_percent: null,
        uptime_seconds: null,
        disk_read_kib_per_sec: null,
        disk_write_kib_per_sec: null,
        network_received_kilobits_per_sec: null,
        network_sent_kilobits_per_sec: null
    };
}

function sampleValue(sample) {
    const raw = sample?.value?.[1];

    if (typeof raw !== 'string' || !raw.trim()) {
        return null;
    }

    const value = Number(raw);

    return Number.isFinite(value) ? value : null;
}

function round(value) {
    return value === null
        ? null
        : Number(value.toFixed(2));
}

function magnitude(value) {
    return value === null
        ? null
        : round(Math.abs(value));
}

function createMetricsClient({
    baseUrl = process.env.PROMETHEUS_URL ||
        'http://127.0.0.1:9090',

    fetchImpl = globalThis.fetch,

    timeoutMs = 4000
} = {}) {

    async function queryVector(query) {

        const url = new URL(
            `${baseUrl.replace(/\/+$/, '')}/api/v1/query`
        );

        url.searchParams.set('query', query);
        url.searchParams.set('lookback_delta', '60s');

        const response = await fetchImpl(url, {
            signal: AbortSignal.timeout(timeoutMs)
        });

        if (!response.ok) {
            throw new Error('Prometheus request failed');
        }

        const body = await response.json();

        if (
            body.status !== 'success' ||
            body.data?.resultType !== 'vector' ||
            !Array.isArray(body.data.result)
        ) {
            throw new Error('Invalid Prometheus response');
        }

        return body.data.result;
    }

    async function getDeviceMetrics(device) {

        if (
            !/^[1-9]\d*$/.test(String(device.tenant_id)) ||
            typeof device.collector_id !== 'string' ||
            !device.collector_id.trim() ||
            typeof device.name !== 'string' ||
            !device.name.trim()
        ) {
            throw new Error('Invalid device identity');
        }

        const labels = [
            'job="netdata"',
            `tenant_id=${JSON.stringify(String(device.tenant_id))}`,
            `collector_id=${JSON.stringify(device.collector_id)}`,
            `device=${JSON.stringify(device.name)}`
        ].join(',');

        function result(status, metrics = emptyMetrics()) {
            return {
                source: 'netdata',
                data_status: status,
                queried_at: new Date().toISOString(),
                metrics
            };
        }

        const targets = await queryVector(`up{${labels}}`);

        if (targets.length === 0) {
            return result('UNAVAILABLE');
        }

        if (targets.length !== 1) {
            throw new Error('Ambiguous Netdata target');
        }

        const targetStatus = sampleValue(targets[0]);

        if (targetStatus === 0) {
            return result('OFFLINE');
        }

        if (targetStatus !== 1) {
            return result('UNAVAILABLE');
        }

        const instance = targets[0].metric?.instance;

        if (typeof instance !== 'string' || !instance) {
            return result('UNAVAILABLE');
        }

        const names = Object.values(METRICS).join('|');

        const selector = [
            `__name__=~"${names}"`,
            labels,
            `instance=${JSON.stringify(instance)}`
        ].join(',');

        const samples = await queryVector(`{${selector}}`);

        function get(name, dimension) {

            const matches = samples.filter(sample =>
                sample.metric?.__name__ === name &&
                (
                    dimension === undefined ||
                    sample.metric?.dimension === dimension
                )
            );

            return matches.length === 1
                ? sampleValue(matches[0])
                : null;
        }

        const idle = get(METRICS.cpu, 'idle');

        const used = get(METRICS.ram, 'used');
        const free = get(METRICS.ram, 'free');
        const cached = get(METRICS.ram, 'cached');
        const buffers = get(METRICS.ram, 'buffers');

        const ramValues = [used, free, cached, buffers];

        const totalRam = ramValues.every(
            value => value !== null && value >= 0
        )
            ? ramValues.reduce((sum, value) => sum + value, 0)
            : null;

        const uptime = get(METRICS.uptime);

        const metrics = {
            cpu_percent:
                idle !== null && idle >= 0 && idle <= 100
                    ? round(100 - idle)
                    : null,

            memory_percent:
                totalRam !== null && totalRam > 0
                    ? round((used / totalRam) * 100)
                    : null,

            uptime_seconds:
                uptime !== null && uptime >= 0
                    ? round(uptime)
                    : null,

            disk_read_kib_per_sec:
                magnitude(get(METRICS.disk, 'reads')),

            disk_write_kib_per_sec:
                magnitude(get(METRICS.disk, 'writes')),

            network_received_kilobits_per_sec:
                magnitude(get(METRICS.network, 'received')),

            network_sent_kilobits_per_sec:
                magnitude(get(METRICS.network, 'sent'))
        };

        const values = Object.values(metrics);

        if (values.every(value => value === null)) {
            return result('NO_DATA', metrics);
        }

        if (values.some(value => value === null)) {
            return result('PARTIAL', metrics);
        }

        return result('LIVE', metrics);
    }

    return {
        getDeviceMetrics
    };
}

module.exports = {
    createMetricsClient
};