const fs = require('node:fs');
const path = require('node:path');
const { pool } = require('./postgres');

async function main() {

    const client = await pool.connect();

    try {

        await client.query(
            'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY'
        );

        const devices = await client.query(`
            SELECT id, name, ip_address, device_type,
                check_interval_seconds,
                retry_interval_seconds,
                max_check_attempts
            FROM devices
            WHERE tenant_id = $1
              AND collector_id = $2
            ORDER BY id
        `, [1, 'nocserver']);

        const services = await client.query(`
            SELECT d.name AS host_name,
                s.name AS service_name,
                s.check_type,

                COALESCE(
                    s.check_interval_seconds,
                    d.check_interval_seconds
                ) AS check_interval_seconds,

                COALESCE(
                    s.retry_interval_seconds,
                    d.retry_interval_seconds
                ) AS retry_interval_seconds,

                COALESCE(
                    s.max_check_attempts,
                    d.max_check_attempts
                ) AS max_check_attempts

            FROM services s
            JOIN devices d ON d.id = s.device_id

            WHERE d.tenant_id = $1
              AND d.collector_id = $2

            ORDER BY d.id, s.id
        `, [1, 'nocserver']);

        await client.query('COMMIT');

        const output = {
            schemaVersion: 1,
            collectorId: 'nocserver',
            exportedAt: new Date().toISOString(),
            devices: devices.rows,
            services: services.rows
        };

        const directory = path.join(__dirname, 'data');

        fs.mkdirSync(directory, { recursive: true });

        fs.writeFileSync(
            path.join(directory, 'monitoring-settings.json'),
            JSON.stringify(output, null, 2)
        );

        console.log('Devices:', output.devices.length);
        console.log('Services:', output.services.length);
        console.log('MONITORING SETTINGS EXPORT PASSED');

    } catch (error) {

        await client.query('ROLLBACK');
        throw error;

    } finally {

        client.release();
    }
}

main()
    .catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    })
    .finally(() => pool.end());