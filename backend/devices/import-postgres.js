const fs = require('node:fs');
const path = require('node:path');
const { pool } = require('./postgres');

const tables = {
    devices: [
        'id', 'tenant_id', 'collector_id', 'name',
        'ip_address', 'device_type', 'status',
        'last_checked_at', 'created_at', 'updated_at'
    ],

    services: [
        'id', 'device_id', 'name', 'check_type',
        'port', 'status', 'plugin_output',
        'last_checked_at', 'created_at', 'updated_at'
    ],

    incidents: [
        'id', 'tenant_id', 'device_id', 'title',
        'severity', 'status', 'opened_at',
        'last_event_at', 'resolved_at'
    ],

    alerts: [
        'id', 'tenant_id', 'collector_id',
        'event_id', 'source_incident_id',
        'device_id', 'service_id', 'incident_id',
        'object_type', 'event_type', 'severity',
        'previous_state', 'current_state',
        'plugin_output', 'occurred_at',
        'received_at', 'raw_payload'
    ]
};

async function main() {

    let client;

    try {

        const data = JSON.parse(fs.readFileSync(
            path.join(
                __dirname, 'data', 'sqlite-migration.json'
            ),
            'utf8'
        ));

        client = await pool.connect();

        await client.query('BEGIN');
        await client.query("SET LOCAL TIME ZONE 'UTC'");

        await client.query(`
            LOCK TABLE devices, services, incidents, alerts
            IN ACCESS EXCLUSIVE MODE
        `);

        // Ensure destination tables are empty.

        for (const table of Object.keys(tables)) {

            if (!Array.isArray(data[table])) {
                throw new Error(`Missing export table: ${table}`);
            }

            const result = await client.query(
                `SELECT COUNT(*)::integer AS count FROM ${table}`
            );

            if (result.rows[0].count !== 0) {
                throw new Error(`${table} is not empty`);
            }
        }

        // Import records in foreign-key dependency order.

        for (const [table, columns] of Object.entries(tables)) {

            const placeholders = columns.map(
                (_, index) => `$${index + 1}`
            ).join(', ');

            for (const row of data[table]) {

                const values = columns.map(column => {

                    if (!Object.hasOwn(row, column)) {
                        throw new Error(
                            `Missing column: ${table}.${column}`
                        );
                    }

                    const value = row[column];

                    if (column === 'raw_payload') {
                        return JSON.stringify(
                            typeof value === 'string'
                                ? JSON.parse(value)
                                : value
                        );
                    }

                    return value;
                });

                await client.query(`
                    INSERT INTO ${table}
                    (${columns.join(', ')})
                    VALUES (${placeholders})
                `, values);
            }

            // Verify imported record count.

            const count = await client.query(
                `SELECT COUNT(*)::integer AS count FROM ${table}`
            );

            if (count.rows[0].count !== data[table].length) {
                throw new Error(`${table}: count mismatch`);
            }

            console.log(
                `${table}: ${data[table].length} records verified`
            );
        }

        // Reset identity sequences to avoid future ID conflicts.

        for (const table of Object.keys(tables)) {

            await client.query(`
                SELECT setval(
                    pg_get_serial_sequence($1, 'id'),
                    COALESCE(MAX(id), 1),
                    MAX(id) IS NOT NULL
                )
                FROM ${table}
            `, [table]);
        }

        await client.query('COMMIT');

        console.log('POSTGRESQL MIGRATION PASSED');

    } catch (error) {

        if (client) {
            await client.query('ROLLBACK');
        }

        console.error('MIGRATION FAILED:', error.message);
        process.exitCode = 1;

    } finally {

        if (client) {
            client.release();
        }

        await pool.end();
    }
}

main();