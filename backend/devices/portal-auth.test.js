// Tests the portal sign-in API and JWT checks against an in-memory stand-in
// for PostgreSQL, so they run without a database.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = crypto.randomBytes(48).toString('base64url');

const {
    hashPassword,
    createPortalAuthRouter,
    authenticatePortalManager
} = require('./portal-auth');
const { jwtSecret } = require('./portal-jwt');

const password = 'correct-horse-battery';

// Answers the handful of queries portal-auth.js makes.
function memoryPool(account) {
    const sessions = [];
    const now = () => Date.now();

    const query = async (sql, params = []) => {
        if (sql.includes('FROM portal_accounts') && sql.includes('email = $1')) {
            const rows = account.email === params[0] && account.active
                ? [account] : [];
            return { rows, rowCount: rows.length };
        }

        if (sql.includes('INSERT INTO portal_sessions')) {
            sessions.push({
                access_hash: params[0],
                refresh_hash: params[1],
                account_id: params[2],
                access_expires_at: now() + 300000,
                refresh_expires_at: now() + 86400000
            });
            return { rows: [], rowCount: 1 };
        }

        if (sql.includes('UPDATE portal_sessions')) {
            const session = sessions.find(item =>
                item.refresh_hash === params[0] &&
                item.refresh_expires_at > now() &&
                account.active);

            if (!session) return { rows: [], rowCount: 0 };

            session.access_hash = params[1];
            session.refresh_hash = params[2];
            session.access_expires_at = Math.min(
                now() + 300000, session.refresh_expires_at
            );

            return {
                rows: [{
                    ...account,
                    refresh_expires_at: new Date(session.refresh_expires_at)
                }],
                rowCount: 1
            };
        }

        if (sql.includes('FROM portal_sessions s')) {
            const found = sessions.some(item =>
                item.access_hash === params[0] &&
                item.account_id === params[1] &&
                item.access_expires_at > now() &&
                item.refresh_expires_at > now() &&
                account.active);

            return found
                ? { rows: [account], rowCount: 1 }
                : { rows: [], rowCount: 0 };
        }

        if (sql.includes('DELETE FROM portal_sessions')) {
            const index = sessions.findIndex(item =>
                item.refresh_hash === params[0]);
            if (index >= 0) sessions.splice(index, 1);
            return { rows: [], rowCount: index >= 0 ? 1 : 0 };
        }

        throw new Error('Unexpected query: ' + sql);
    };

    return { query, sessions };
}

async function startServer() {
    const salt = crypto.randomBytes(16).toString('hex');
    const account = {
        id: 'usr-02',
        tenant_id: '1',
        name: 'Ops Engineer 01',
        email: 'perera@innovera.online',
        role: 'engineer',
        password_salt: salt,
        password_hash: await hashPassword(password, salt),
        active: true
    };
    const pool = memoryPool(account);

    const app = express();
    app.use(express.json());
    app.use('/api/auth', createPortalAuthRouter(pool));
    app.get('/api/protected', authenticatePortalManager(pool), (req, res) => {
        res.json(req.collectorManager);
    });

    const server = await new Promise(resolve => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    const base = `http://127.0.0.1:${server.address().port}`;

    return { account, pool, server, base };
}

function post(base, path, body, cookie) {
    return fetch(base + path, {
        method: 'POST',
        headers: {
            ...(body ? { 'Content-Type': 'application/json' } : {}),
            ...(cookie ? { Cookie: cookie } : {})
        },
        body: body ? JSON.stringify(body) : undefined
    });
}

function protectedStatus(base, token) {
    return fetch(base + '/api/protected', {
        headers: { Authorization: `Bearer ${token}` }
    }).then(response => response.status);
}

async function login(base) {
    const response = await post(base, '/api/auth/login', {
        email: 'perera@innovera.online',
        password
    });
    assert.equal(response.status, 200);

    const cookie = response.headers.get('set-cookie').split(';')[0];
    return { body: await response.json(), cookie };
}

test('portal JWT authentication', async t => {
    const { account, pool, server, base } = await startServer();
    t.after(() => server.close());

    await t.test('login returns a signed HS256 JWT with the user claims', async () => {
        const { body, cookie } = await login(base);

        assert.equal(body.expiresIn, 300);
        assert.deepEqual(body.user, {
            id: 'usr-02',
            name: 'Ops Engineer 01',
            email: 'perera@innovera.online',
            role: 'engineer',
            tenantId: 1
        });
        assert.match(cookie, /^noc_portal_refresh=[a-f0-9]{64}$/);

        const header = JSON.parse(
            Buffer.from(body.accessToken.split('.')[0], 'base64url')
        );
        assert.equal(header.alg, 'HS256');

        const claims = jwt.verify(body.accessToken, process.env.JWT_SECRET);
        assert.equal(claims.sub, 'usr-02');
        assert.equal(claims.tid, 1);
        assert.equal(claims.role, 'engineer');
        assert.equal(claims.iss, 'innovera-noc');
        assert.equal(claims.aud, 'innovera-portal');
        assert.equal(claims.exp - claims.iat, 300);

        // The database keeps only a hash of the token id, never the token.
        assert.ok(pool.sessions.every(item =>
            item.access_hash !== body.accessToken &&
            item.access_hash !== claims.jti));
    });

    await t.test('a valid token reaches a protected route', async () => {
        const { body } = await login(base);
        const response = await fetch(base + '/api/protected', {
            headers: { Authorization: `Bearer ${body.accessToken}` }
        });

        assert.equal(response.status, 200);
        assert.equal((await response.json()).role, 'engineer');
    });

    await t.test('wrong password and missing tokens are rejected', async () => {
        const response = await post(base, '/api/auth/login', {
            email: 'perera@innovera.online',
            password: 'wrong-password-123'
        });
        assert.equal(response.status, 401);

        assert.equal((await fetch(base + '/api/protected')).status, 401);
        assert.equal(await protectedStatus(base, 'not-a-jwt'), 401);
    });

    await t.test('tampered, forged, unsigned and expired tokens are rejected', async () => {
        const { body } = await login(base);
        const claims = jwt.decode(body.accessToken);
        const [head, , signature] = body.accessToken.split('.');

        const elevated = Buffer.from(JSON.stringify({
            ...claims, role: 'admin'
        })).toString('base64url');
        assert.equal(
            await protectedStatus(base, `${head}.${elevated}.${signature}`), 401
        );

        const options = {
            issuer: 'innovera-noc',
            audience: 'innovera-portal',
            subject: claims.sub,
            jwtid: claims.jti
        };
        const payload = { tid: 1, role: 'admin' };

        const forged = jwt.sign(payload, 'a-different-secret-that-is-long-enough', {
            ...options, expiresIn: 300
        });
        assert.equal(await protectedStatus(base, forged), 401);

        const unsigned = jwt.sign(payload, null, {
            ...options, algorithm: 'none', expiresIn: 300
        });
        assert.equal(await protectedStatus(base, unsigned), 401);

        const expired = jwt.sign(payload, process.env.JWT_SECRET, {
            ...options, expiresIn: -60
        });
        assert.equal(await protectedStatus(base, expired), 401);

        const wrongAudience = jwt.sign(payload, process.env.JWT_SECRET, {
            ...options, audience: 'someone-else', expiresIn: 300
        });
        assert.equal(await protectedStatus(base, wrongAudience), 401);
    });

    await t.test('refresh rotates both tokens and retires the old ones', async () => {
        const first = await login(base);
        const response = await post(base, '/api/auth/refresh', null, first.cookie);
        assert.equal(response.status, 200);

        const next = await response.json();
        const nextCookie = response.headers.get('set-cookie').split(';')[0];

        assert.notEqual(next.accessToken, first.body.accessToken);
        assert.notEqual(nextCookie, first.cookie);
        assert.equal(await protectedStatus(base, next.accessToken), 200);
        assert.equal(await protectedStatus(base, first.body.accessToken), 401);

        const reused = await post(base, '/api/auth/refresh', null, first.cookie);
        assert.equal(reused.status, 401);
    });

    await t.test('sign-out revokes the access token at once', async () => {
        const { body, cookie } = await login(base);
        assert.equal(await protectedStatus(base, body.accessToken), 200);

        const response = await post(base, '/api/auth/logout', null, cookie);
        assert.equal(response.status, 204);
        assert.equal(await protectedStatus(base, body.accessToken), 401);
    });

    await t.test('disabling an account blocks its existing token', async () => {
        const { body } = await login(base);
        account.active = false;

        try {
            assert.equal(await protectedStatus(base, body.accessToken), 401);
        } finally {
            account.active = true;
        }
    });
});

test('a missing or short JWT_SECRET stops the backend', () => {
    const saved = process.env.JWT_SECRET;

    try {
        delete process.env.JWT_SECRET;
        assert.throws(jwtSecret, /JWT_SECRET/);

        process.env.JWT_SECRET = 'too-short';
        assert.throws(jwtSecret, /JWT_SECRET/);
    } finally {
        process.env.JWT_SECRET = saved;
    }
});
