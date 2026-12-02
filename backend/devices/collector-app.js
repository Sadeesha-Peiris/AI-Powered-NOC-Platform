const express = require('express');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const { createDatabase } = require('./database');
const { createAlertRouter } = require('./alert-routes');

const dataDirectory = path.join(__dirname, 'data');

const apiKey = fs.readFileSync(
    path.join(dataDirectory, 'collector.key'),
    'utf8'
).trim();

if (!/^[a-f0-9]{64}$/.test(apiKey)) {
    throw new Error('Invalid collector key');
}

const db = createDatabase(
    path.join(dataDirectory, 'noc.db')
);

db.exec('PRAGMA busy_timeout = 5000');

const app = express();

app.disable('x-powered-by');

app.use('/api/alerts', (req, res, next) => {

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

app.use(express.json({ limit: '32kb' }));

app.use('/api/alerts', createAlertRouter(db));

app.listen(3002, '192.168.56.1', () => {
    console.log('Authenticated collector API running');
    console.log('http://192.168.56.1:3002');
});