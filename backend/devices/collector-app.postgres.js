const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const {
    ensureCollectorRegistry,
    bootstrapLegacyCollector,
    authenticateCollector
} = require('./collector-registry');

const { pool } = require('./postgres');

const {
    createStatusRouter
} = require('./status-routes');

const {
    createCollectorSettingsRouter
} = require('./collector-settings-routes');

const {
    createAlertRouter
} = require('./alert-routes.postgres');

const apiKey = fs.readFileSync(
    path.join(__dirname, 'data', 'collector.key'),
    'utf8'
).trim();

if (!/^[a-f0-9]{64}$/.test(apiKey)) {
    throw new Error('Invalid collector key');
}

const app = express();

app.disable('x-powered-by');

app.use(
    ['/api/alerts', '/api/collector'],
    authenticateCollector(pool)
);

app.use(
    '/api/collector',
    createCollectorSettingsRouter(pool)
);


app.use(express.json({ limit: '32kb' }));

app.use('/api/alerts', createAlertRouter(pool));

app.use('/api/collector', createStatusRouter(pool));

async function start() {

    await pool.query('SELECT 1');
    await ensureCollectorRegistry(pool);
    await bootstrapLegacyCollector(pool, apiKey);

    app.listen(3002, process.env.COLLECTOR_BIND_HOST || '192.168.56.1', () => {
        console.log('PostgreSQL Collector API running');
        console.log('http://192.168.56.1:3002');
    });
}

start().catch(error => {
    console.error(error.message);
    process.exit(1);
});
