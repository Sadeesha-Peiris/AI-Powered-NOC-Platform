const express = require('express');
const path = require('node:path');
const fs = require('node:fs');

const { createDatabase } = require('./database');
const { createDeviceRouter } = require('./routes');
const { createAlertRouter } = require('./alert-routes');

const app = express();

// Persistent database configuration
const dataDirectory = path.join(__dirname, 'data');

fs.mkdirSync(dataDirectory, {
    recursive: true
});

const databasePath = path.join(dataDirectory, 'noc.db');

const db = createDatabase(databasePath);

console.log('Database path:', databasePath);
console.log('Database exists:', fs.existsSync(databasePath));

app.use(express.json({ limit: '32kb' }));

// Local development authentication only
app.use((req, res, next) => {
    req.user = {
        id: 1,
        tenantId: 1,
        role: 'ENGINEER'
    };

    next();
});

// Health endpoint
app.get('/api/health', (req, res) => {
    res.json({ status: 'OK' });
});

// Device and Service APIs
app.use('/api/devices', createDeviceRouter(db));

// Alert Ingestion API
app.use('/api/alerts', (req, res, next) => {
    req.collector = {
        tenantId: 1,
        collectorId: 'test-collector'
    };

    next();

}, createAlertRouter(db));

if (require.main === module) {
    app.listen(3001, '127.0.0.1', () => {
        console.log('NOC development API running');
        console.log('http://127.0.0.1:3001');
    });
}

module.exports = { app, db };