const {
    createDeviceMetricsRouter
} = require('./metrics-routes');

const {
    startCollectorHealthWatcher
} = require('./collector-health-watcher');

const {
    startRealtimeListener
} = require('./realtime-listener');

const { createServer } = require('node:http');
const { createRealtimeServer } = require('./realtime');

const express = require('express');
const { pool } = require('./postgres');

const {
    createDeviceRouter
} = require('./routes.postgres');

const {
    createLiveStatusRouter
} = require('./live-status-routes');

const {
    createCollectorHealthRouter
} = require('./collector-health-routes');

const {
    createAlertRouter
} = require('./alert-routes.postgres');

const {
    createSettingsRouter
} = require('./settings-routes');

const app = express();

const httpServer = createServer(app);
const io = createRealtimeServer(httpServer);

startRealtimeListener(pool, io);

startCollectorHealthWatcher(pool, io);

app.use(express.json({ limit: '32kb' }));

// Temporary development authentication
app.use((req, res, next) => {
    req.user = {
        id: 1,
        tenantId: 1,
        role: 'ENGINEER'
    };

    next();
});

app.use('/api/live', createLiveStatusRouter(pool));

app.use(
    '/api/collectors',
    createCollectorHealthRouter(pool)
);

app.get('/api/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');

        res.json({
            status: 'OK',
            database: 'PostgreSQL'
        });
    } catch {
        res.status(503).json({
            status: 'ERROR',
            database: 'PostgreSQL'
        });
    }
});

app.use(
    '/api/devices',
    createDeviceMetricsRouter(pool)
);

app.use('/api/devices', createSettingsRouter(pool));

app.use('/api/devices', createDeviceRouter(pool));

app.use('/api/devices', createSettingsRouter(pool));

app.use('/api/devices', createDeviceRouter(pool));

app.use('/api/alerts', (req, res, next) => {
    req.collector = {
        tenantId: 1,
        collectorId: 'test-collector'
    };

    next();
}, createAlertRouter(pool));

httpServer.listen(3003, process.env.APP_BIND_HOST || '127.0.0.1', () => {
    console.log('PostgreSQL backend running');
    console.log('Device API: /api/devices');
    console.log('Alert API: /api/alerts/ingest');
    console.log('http://127.0.0.1:3003');
});
