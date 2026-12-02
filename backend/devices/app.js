const express = require('express');
const { createDatabase } = require('./database');
const { createDeviceRouter } = require('./routes');

const app = express();
const db = createDatabase();

app.use(express.json({ limit: '32kb' }));

// Local development only.
// Replace with Supun's authentication middleware.
app.use((req, res, next) => {
    req.user = {
        id: 1,
        tenantId: 1,
        role: 'ENGINEER'
    };

    next();
});

app.get('/api/health', (req, res) => {
    res.json({ status: 'OK' });
});

app.use('/api/devices', createDeviceRouter(db));

if (require.main === module) {
    app.listen(3001, '127.0.0.1', () => {
        console.log('NOC development API running');
        console.log('http://127.0.0.1:3001');
    });
}

module.exports = { app, db };