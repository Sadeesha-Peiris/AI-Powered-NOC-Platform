const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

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

app.use(['/api/alerts', '/api/collector'], (req, res, next) => {

    const supplied = Buffer.from(
        req.get('X-Collector-Key') || ''
    );

    const expected = Buffer.from(apiKey);

    if (supplied.length !== expected.length ||
        !crypto.timingSafeEqual(supplied, expected)) {

        return res.status(401).json({
            error: 'Invalid collector authentication'
        });
    }

    req.collector = {
        tenantId: 1,
        collectorId: 'nocserver'
    };

    next();
});

app.use(
    '/api/collector',
    createCollectorSettingsRouter(pool)
);


app.use(express.json({ limit: '32kb' }));

app.use('/api/alerts', createAlertRouter(pool));

app.use('/api/collector', createStatusRouter(pool));

async function start() {

    await pool.query('SELECT 1');

    app.listen(3002, '192.168.56.1', () => {
        console.log('PostgreSQL Collector API running');
        console.log('http://192.168.56.1:3002');
    });
}

start().catch(error => {
    console.error(error.message);
    process.exit(1);
});

app.use('/api/collector', createStatusRouter(pool));