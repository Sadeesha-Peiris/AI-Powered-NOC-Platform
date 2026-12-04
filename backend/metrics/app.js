const express = require('express');
const axios = require('axios');
const app = express();
const PORT = process.env.PORT || 4000;
const PROMETHEUS_URL = process.env.PROMETHEUS_URL || 'http://localhost:9090';
app.get('/api/status', async (req, res) => {
const deviceId = req.query.deviceId || 'd-101';
const cpuQuery = `100 - (avg by (device_id, hostname) (rate(node_cpu_seconds_total{mode="idle",device_id="${deviceId}"}[1m])) * 100)`;
try {
const response = await axios.get(`${PROMETHEUS_URL}/api/v1/query`, {
params: { query: cpuQuery },
timeout: 3000
});
const result = response.data?.data?.result || [];
const cpuPercent = result.length > 0 ? Number(Number(result[0].value[1]).toFixed(2)) : null;
res.json({
source: 'prometheus-live',
project: 'AI-Powered NOC Platform - Metrics & Visualization',
device_id: deviceId,
cpu_percent: cpuPercent,
timestamp: new Date().toISOString()
});
} catch (err) {
res.json({
source: 'demo-fallback',
project: 'AI-Powered NOC Platform - Metrics & Visualization',
device_id: deviceId,
cpu_percent: 18.4,
note: 'Fallback telemetry while Prometheus is offline',
timestamp: new Date().toISOString()
});
}
});
app.listen(PORT, () => {
console.log(`Demo API listening on http://localhost:${PORT}/api/status`);
});
