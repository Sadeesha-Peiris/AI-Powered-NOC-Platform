const express = require('express');
const { isIP } = require('node:net');

function createDeviceRouter(db) {
    const router = express.Router();

    const deviceTypes = [
        'ROUTER', 'SWITCH', 'FIREWALL', 'SERVER', 'OTHER'
    ];

    const checkTypes = [
        'ICMP', 'SNMP', 'TCP', 'SSH',
        'HTTP', 'HTTPS', 'OTHER'
    ];

    function validText(value) {
        return typeof value === 'string'
            && value.trim().length > 0
            && value.length <= 200;
    }

    function validDevice(body) {
        return body
            && validText(body.name)
            && validText(body.collector_id)
            && typeof body.ip_address === 'string'
            && isIP(body.ip_address) !== 0
            && deviceTypes.includes(body.device_type);
    }

    function validService(body) {
        return body
            && validText(body.name)
            && checkTypes.includes(body.check_type)
            && (
                body.port == null ||
                (Number.isInteger(body.port)
                    && body.port >= 1
                    && body.port <= 65535)
            );
    }

    function findDevice(id, tenantId) {
        return db.prepare(`
            SELECT * FROM devices
            WHERE id = ? AND tenant_id = ?
        `).get(id, tenantId);
    }

    router.use((req, res, next) => {
        const tenantId = req.user?.tenantId;

        if (!Number.isSafeInteger(tenantId) || tenantId < 1) {
            return res.status(401).json({
                error: 'Authentication required'
            });
        }

        req.tenantId = tenantId;
        next();
    });

    // LIST DEVICES

    router.get('/', (req, res) => {
        const devices = db.prepare(`
            SELECT * FROM devices
            WHERE tenant_id = ?
            ORDER BY id DESC
        `).all(req.tenantId);

        res.json(devices);
    });

    // GET DEVICE

    router.get('/:id', (req, res) => {
        const device = findDevice(
            req.params.id, req.tenantId
        );

        if (!device) {
            return res.status(404).json({
                error: 'Device not found'
            });
        }

        res.json(device);
    });

    // ADD DEVICE

    router.post('/', (req, res) => {
        if (!validDevice(req.body)) {
            return res.status(400).json({
                error: 'Invalid device details'
            });
        }

        const { name, ip_address,
            device_type, collector_id } = req.body;

        const result = db.prepare(`
            INSERT INTO devices
            (tenant_id, collector_id, name,
             ip_address, device_type)
            VALUES (?, ?, ?, ?, ?)
        `).run(
            req.tenantId,
            collector_id.trim(),
            name.trim(),
            ip_address,
            device_type
        );

        res.status(201).json(
            findDevice(result.lastInsertRowid, req.tenantId)
        );
    });

    // UPDATE DEVICE

    router.put('/:id', (req, res) => {
        if (!findDevice(req.params.id, req.tenantId)) {
            return res.status(404).json({
                error: 'Device not found'
            });
        }

        if (!validDevice(req.body)) {
            return res.status(400).json({
                error: 'Invalid device details'
            });
        }

        const { name, ip_address,
            device_type, collector_id } = req.body;

        db.prepare(`
            UPDATE devices
            SET name = ?, ip_address = ?,
                device_type = ?, collector_id = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND tenant_id = ?
        `).run(
            name.trim(),
            ip_address,
            device_type,
            collector_id.trim(),
            req.params.id,
            req.tenantId
        );

        res.json(findDevice(req.params.id, req.tenantId));
    });

    // DELETE DEVICE

    router.delete('/:id', (req, res) => {
        const result = db.prepare(`
            DELETE FROM devices
            WHERE id = ? AND tenant_id = ?
        `).run(req.params.id, req.tenantId);

        if (!result.changes) {
            return res.status(404).json({
                error: 'Device not found'
            });
        }

        res.json({ message: 'Device removed' });
    });

    // VERIFY PARENT DEVICE FOR SERVICE ROUTES

    router.use('/:id/services', (req, res, next) => {
        if (!findDevice(req.params.id, req.tenantId)) {
            return res.status(404).json({
                error: 'Device not found'
            });
        }

        next();
    });

    // LIST SERVICES

    router.get('/:id/services', (req, res) => {
        const services = db.prepare(`
            SELECT * FROM services
            WHERE device_id = ?
            ORDER BY id
        `).all(req.params.id);

        res.json(services);
    });

    // ADD SERVICE

    router.post('/:id/services', (req, res) => {
        if (!validService(req.body)) {
            return res.status(400).json({
                error: 'Invalid service details'
            });
        }

        const { name, check_type, port } = req.body;

        const result = db.prepare(`
            INSERT INTO services
            (device_id, name, check_type, port)
            VALUES (?, ?, ?, ?)
        `).run(
            req.params.id,
            name.trim(),
            check_type,
            port ?? null
        );

        const service = db.prepare(`
            SELECT * FROM services WHERE id = ?
        `).get(result.lastInsertRowid);

        res.status(201).json(service);
    });

    // UPDATE SERVICE

    router.put('/:id/services/:serviceId', (req, res) => {
        if (!validService(req.body)) {
            return res.status(400).json({
                error: 'Invalid service details'
            });
        }

        const { name, check_type, port } = req.body;

        const result = db.prepare(`
            UPDATE services
            SET name = ?, check_type = ?, port = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND device_id = ?
        `).run(
            name.trim(),
            check_type,
            port ?? null,
            req.params.serviceId,
            req.params.id
        );

        if (!result.changes) {
            return res.status(404).json({
                error: 'Service not found'
            });
        }

        res.json(db.prepare(`
            SELECT * FROM services
            WHERE id = ? AND device_id = ?
        `).get(req.params.serviceId, req.params.id));
    });

    // DELETE SERVICE

    router.delete('/:id/services/:serviceId', (req, res) => {
        const result = db.prepare(`
            DELETE FROM services
            WHERE id = ? AND device_id = ?
        `).run(
            req.params.serviceId,
            req.params.id
        );

        if (!result.changes) {
            return res.status(404).json({
                error: 'Service not found'
            });
        }

        res.json({ message: 'Service removed' });
    });

    // ERROR HANDLING

    router.use((err, req, res, next) => {
        if (err.errcode === 2067) {
            return res.status(409).json({
                error: 'Duplicate device or service'
            });
        }

        console.error(err.message);

        res.status(500).json({
            error: 'Internal server error'
        });
    });

    return router;
}

module.exports = { createDeviceRouter };