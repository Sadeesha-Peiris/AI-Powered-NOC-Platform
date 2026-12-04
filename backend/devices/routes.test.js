const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { createDatabase } = require('./database');
const { createDeviceRouter } = require('./routes');

let db;
let server;
let base;

before(async () => {
    db = createDatabase();

    const app = express();
    app.use(express.json());

    // Test authentication only
    app.use((req, res, next) => {
        const tenant = req.headers['x-test-tenant'];

        if (tenant) {
            req.user = {
                id: 1,
                tenantId: Number(tenant),
                role: 'ENGINEER'
            };
        }

        next();
    });

    app.use('/api/devices', createDeviceRouter(db));

    await new Promise(resolve => {
        server = app.listen(0, '127.0.0.1', resolve);
    });

    base = `http://127.0.0.1:${server.address().port}/api/devices`;
});

after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
});

async function request(method, path = '', body, tenant = 1) {
    const headers = {
        'Content-Type': 'application/json'
    };

    if (tenant !== null) {
        headers['x-test-tenant'] = String(tenant);
    }

    const response = await fetch(base + path, {
        method,
        headers,
        body: body === undefined
            ? undefined
            : JSON.stringify(body)
    });

    return {
        status: response.status,
        body: await response.json()
    };
}

const deviceData = {
    name: 'Test-Router',
    ip_address: '192.0.2.1',
    device_type: 'ROUTER',
    collector_id: 'test-collector'
};

let deviceId;
let serviceId;

test('01 - Reject unauthenticated request', async () => {
    const r = await request('GET', '', undefined, null);
    assert.equal(r.status, 401);
});

test('02 - Empty device list', async () => {
    const r = await request('GET');
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, []);
});

test('03 - Create device', async () => {
    const r = await request('POST', '', deviceData);
    assert.equal(r.status, 201);
    assert.equal(r.body.status, 'UNKNOWN');
    deviceId = r.body.id;
});

test('04 - Retrieve device', async () => {
    const r = await request('GET', `/${deviceId}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.name, 'Test-Router');
});

test('05 - Reject duplicate device', async () => {
    const r = await request('POST', '', deviceData);
    assert.equal(r.status, 409);
});

test('06 - Reject invalid IP address', async () => {
    const r = await request('POST', '', {
        ...deviceData,
        ip_address: 'invalid-ip'
    });

    assert.equal(r.status, 400);
});

test('07 - Update device', async () => {
    const r = await request('PUT', `/${deviceId}`, {
        ...deviceData,
        name: 'Updated-Router'
    });

    assert.equal(r.status, 200);
    assert.equal(r.body.name, 'Updated-Router');
});

test('08 - Create service', async () => {
    const r = await request(
        'POST',
        `/${deviceId}/services`,
        {
            name: 'SSH',
            check_type: 'SSH',
            port: 22
        }
    );

    assert.equal(r.status, 201);
    serviceId = r.body.id;
});

test('09 - Retrieve device services', async () => {
    const r = await request(
        'GET',
        `/${deviceId}/services`
    );

    assert.equal(r.status, 200);
    assert.equal(r.body.length, 1);
});

test('10 - Reject duplicate service', async () => {
    const r = await request(
        'POST',
        `/${deviceId}/services`,
        {
            name: 'SSH',
            check_type: 'SSH',
            port: 22
        }
    );

    assert.equal(r.status, 409);
});

test('11 - Reject invalid port', async () => {
    const r = await request(
        'POST',
        `/${deviceId}/services`,
        {
            name: 'Invalid service',
            check_type: 'TCP',
            port: 70000
        }
    );

    assert.equal(r.status, 400);
});

test('12 - Update service', async () => {
    const r = await request(
        'PUT',
        `/${deviceId}/services/${serviceId}`,
        {
            name: 'SSH Updated',
            check_type: 'SSH',
            port: 2222
        }
    );

    assert.equal(r.status, 200);
    assert.equal(r.body.port, 2222);
});

test('13 - Tenant device isolation', async () => {
    const r = await request(
        'GET',
        `/${deviceId}`,
        undefined,
        2
    );

    assert.equal(r.status, 404);
});

test('14 - Tenant service isolation', async () => {
    const r = await request(
        'GET',
        `/${deviceId}/services`,
        undefined,
        2
    );

    assert.equal(r.status, 404);
});

test('15 - Delete service', async () => {
    const r = await request(
        'DELETE',
        `/${deviceId}/services/${serviceId}`
    );

    assert.equal(r.status, 200);
});

test('16 - Delete device', async () => {
    const r = await request('DELETE', `/${deviceId}`);
    assert.equal(r.status, 200);
});

test('17 - Verify final empty device list', async () => {
    const r = await request('GET');
    assert.deepEqual(r.body, []);
});