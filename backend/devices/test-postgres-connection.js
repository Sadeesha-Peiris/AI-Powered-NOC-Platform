const { pool } = require('./postgres');

async function main() {
    try {
        const result = await pool.query(`
            SELECT
                current_database() AS database,
                current_user AS username,
                NOW() AS server_time
        `);

        console.table(result.rows);

        const tables = await pool.query(`
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public'
            ORDER BY table_name
        `);

        console.table(tables.rows);

        console.log('POSTGRESQL CONNECTION PASSED');

    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;

    } finally {
        await pool.end();
    }
}

main();