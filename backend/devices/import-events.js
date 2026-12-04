const fs = require('node:fs');
const path = require('node:path');

const { createDatabase } = require('./database');
const { ingestAlert } = require('../alerts/ingest');

const dataDirectory = path.join(__dirname, 'data');

const db = createDatabase(
    path.join(dataDirectory, 'noc.db')
);

const file = path.join(
    dataDirectory,
    'noc-events-export.jsonl'
);

let imported = 0;
let duplicates = 0;
let failed = 0;

try {
    const lines = fs.readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .filter(line => line.trim());

    for (const line of lines) {
        try {
            const event = JSON.parse(line);

            const result = ingestAlert(db, event, {
                tenantId: 1,
                collectorId: 'nocserver'
            });

            if (result.duplicate) {
                duplicates++;
            } else {
                imported++;
            }

            console.log(
                result.duplicate ? 'DUPLICATE' : 'IMPORTED',
                event.deviceName,
                event.serviceName || 'HOST',
                event.eventType
            );

        } catch (error) {
            failed++;
            console.error('IMPORT FAILED:', error.message);

            // Preserve event order.
            // Do not skip a failed problem event.
            break;
        }
    }

    console.log('\nIMPORT SUMMARY');
    console.log('Available:', lines.length);
    console.log('Imported:', imported);
    console.log('Duplicates:', duplicates);
    console.log('Failed:', failed);
    console.log(
        'Unprocessed:',
        lines.length - imported - duplicates - failed
    );

    console.table(db.prepare(`
        SELECT
            (SELECT COUNT(*) FROM devices) AS devices,
            (SELECT COUNT(*) FROM services) AS services,
            (SELECT COUNT(*) FROM alerts) AS alerts,
            (SELECT COUNT(*) FROM incidents) AS incidents
    `).get());

} finally {
    db.close();
}

if (failed > 0) {
    process.exitCode = 1;
}