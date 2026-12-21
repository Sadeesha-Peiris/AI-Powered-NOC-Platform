const { isIP } = require('node:net');

const DEVICE_TYPES = new Set([
    'ROUTER', 'SWITCH', 'FIREWALL',
    'SERVER', 'OTHER'
]);

const CHECK_TYPES = new Set([
    'ICMP', 'SNMP', 'TCP', 'SSH',
    'HTTP', 'HTTPS', 'OTHER'
]);

function validName(value) {
    return typeof value === 'string' &&
        value.trim().length > 0 &&
        value.length <= 255;
}

function validInteger(value, min, max) {
    return Number.isInteger(value) &&
        value >= min && value <= max;
}

function validSettings(record) {
    return (
        validInteger(
            record.checkIntervalSeconds, 10, 86400
        ) &&
        validInteger(
            record.retryIntervalSeconds, 10, 3600
        ) &&
        validInteger(
            record.maxCheckAttempts, 1, 20
        )
    );
}

async function autoOnboard(
    client, tenantId, collectorId, data
) {

    const result = {
        createdDevices: 0,
        createdServices: 0
    };

    const metadata = data.metadata;

    if (!metadata) return result;

    if (!Array.isArray(metadata.hosts) ||
        !Array.isArray(metadata.services) ||
        metadata.hosts.length > 5000 ||
        metadata.services.length > 20000) {

        throw Object.assign(
            new Error('Invalid onboarding metadata'),
            { status: 400 }
        );
    }

    const hostNames = new Set(
        data.hosts.map(host => host.hostName)
    );

    const serviceNames = new Set(
        data.services.map(service =>
            JSON.stringify([
                service.hostName,
                service.serviceName
            ])
        )
    );

    for (const host of metadata.hosts) {

        if (!host ||
            !validName(host.hostName) ||
            !hostNames.has(host.hostName) ||
            !isIP(host.ipAddress || '') ||
            !DEVICE_TYPES.has(host.deviceType) ||
            !validSettings(host)) {
            continue;
        }

	const excluded = await client.query(`
    SELECT 1
    FROM onboarding_exclusions
    WHERE tenant_id = $1
      AND collector_id = $2
      AND host_name = $3
      AND service_name = ''
`, [
    tenantId,
    collectorId,
    host.hostName
]);

if (excluded.rowCount > 0) {
    continue;
}

        const inserted = await client.query(`
            INSERT INTO devices (
                tenant_id,
                collector_id,
                name,
                ip_address,
                device_type,
                check_interval_seconds,
                retry_interval_seconds,
                max_check_attempts
            )
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8)

            ON CONFLICT (
                tenant_id, collector_id, name
            )
            DO NOTHING

            RETURNING id
        `, [
            tenantId,
            collectorId,
            host.hostName,
            host.ipAddress,
            host.deviceType,
            host.checkIntervalSeconds,
            host.retryIntervalSeconds,
            host.maxCheckAttempts
        ]);

        result.createdDevices += inserted.rowCount;
    }

    for (const service of metadata.services) {

        if (!service ||
            !validName(service.hostName) ||
            !validName(service.serviceName) ||
            !CHECK_TYPES.has(service.checkType) ||
            !validSettings(service) ||
            !serviceNames.has(JSON.stringify([
                service.hostName,
                service.serviceName
            ])) ||
            (service.port != null &&
                !validInteger(service.port, 1, 65535))) {
            continue;
        }

	const excluded = await client.query(`
    SELECT 1
    FROM onboarding_exclusions
    WHERE tenant_id = $1
      AND collector_id = $2
      AND host_name = $3
      AND service_name IN ('', $4)
`, [
    tenantId,
    collectorId,
    service.hostName,
    service.serviceName
]);

if (excluded.rowCount > 0) {
    continue;
}

        const inserted = await client.query(`
            INSERT INTO services (
                device_id,
                name,
                check_type,
                port,
                check_interval_seconds,
                retry_interval_seconds,
                max_check_attempts
            )
            SELECT id, $4, $5, $6, $7, $8, $9
            FROM devices
            WHERE tenant_id = $1
              AND collector_id = $2
              AND name = $3
AND config_source = 'EXTERNAL'
            ON CONFLICT (device_id, name)
            DO NOTHING

            RETURNING id
        `, [
            tenantId,
            collectorId,
            service.hostName,
            service.serviceName,
            service.checkType,
            service.port ?? null,
            service.checkIntervalSeconds,
            service.retryIntervalSeconds,
            service.maxCheckAttempts
        ]);

        result.createdServices += inserted.rowCount;
    }

    return result;
}

module.exports = { autoOnboard };