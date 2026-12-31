const express = require('express');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { hashKey } = require('./collector-registry');
const {
    jwtSecret,
    newTokenId,
    signAccessToken,
    verifyAccessToken
} = require('./portal-jwt');

const scrypt = promisify(crypto.scrypt);
const token = () => crypto.randomBytes(32).toString('hex');

async function hashPassword(password, salt) {
    const result = await scrypt(
        password,
        Buffer.from(salt, 'hex'),
        64,
        { N: 32768, r: 8, p: 3, maxmem: 67108864 }
    );
    return result.toString('hex');
}

async function ensurePortalAuthSchema(pool) {
    const sql = fs.readFileSync(
        path.join(__dirname, '../database/postgresql/portal-auth-schema.sql'),
        'utf8'
    );

    await pool.query(sql);
}

function publicUser(row) {
    return {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        tenantId: Number(row.tenant_id)
    };
}

const cookieName = 'noc_portal_refresh';

const cookieOptions = {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.PORTAL_COOKIE_SECURE === 'true',
    path: '/'
};

function refreshCookie(req) {
    const match = (req.headers.cookie || '').match(
        /(?:^|;\s*)noc_portal_refresh=([a-f0-9]{64})(?:;|$)/
    );

    return match ? match[1] : null;
}

function createPortalAuthRouter(pool) {
    const router = express.Router();
    const attempts = new Map();

    router.use((req, res, next) => {
        res.set('Cache-Control', 'no-store');
        next();
    });

    router.post('/login', async (req, res) => {
        const now = Date.now();

        for (const [ip, attempt] of attempts) {
            if (attempt.until <= now) attempts.delete(ip);
        }

        const attempt = attempts.get(req.ip) || {
            count: 0,
            until: now + 60000
        };

        attempt.count++;
        attempts.set(req.ip, attempt);

        if (attempt.count > 15) {
            return res.status(429).json({
                error: 'Too many login attempts'
            });
        }

        const email = String(req.body?.email || '')
            .trim().toLowerCase();

        const password = String(req.body?.password || '');

        if (!email || password.length < 12 || password.length > 256) {
            return res.status(401).json({
                error: 'Invalid credentials'
            });
        }

        const result = await pool.query(`
            SELECT * FROM portal_accounts
            WHERE email = $1 AND active = TRUE
        `, [email]);

        const user = result.rows[0];

        const actual = await hashPassword(
            password,
            user?.password_salt || '00000000000000000000000000000000'
        );

        const expected = user?.password_hash || '0'.repeat(128);

        if (!user || !crypto.timingSafeEqual(
            Buffer.from(actual, 'hex'),
            Buffer.from(expected, 'hex')
        )) {
            return res.status(401).json({
                error: 'Invalid credentials'
            });
        }

        const access = signAccessToken(user);
        const refresh = token();

        // access_hash stores the hash of the JWT's id (jti), not the token.
        await pool.query(`
            INSERT INTO portal_sessions
            VALUES (
                $1, $2, $3,
                NOW() + INTERVAL '5 minutes',
                NOW() + INTERVAL '24 hours'
            )
        `, [hashKey(access.jti), hashKey(refresh), user.id]);

        res.cookie(cookieName, refresh, {
            ...cookieOptions,
            maxAge: 86400000
        });

        res.json({
            accessToken: access.token,
            expiresIn: access.expiresIn,
            user: publicUser(user)
        });
    });

    router.post('/refresh', async (req, res) => {
        const previous = refreshCookie(req);

        if (!previous) return res.sendStatus(401);

        const jti = newTokenId();
        const refresh = token();

        const result = await pool.query(`
            UPDATE portal_sessions s
            SET access_hash = $2,
                refresh_hash = $3,
                access_expires_at = LEAST(
                    NOW() + INTERVAL '5 minutes',
                    s.refresh_expires_at
                )
            FROM portal_accounts a
            WHERE s.refresh_hash = $1
                AND s.account_id = a.id
                AND s.refresh_expires_at > NOW()
                AND a.active = TRUE
            RETURNING a.*, s.refresh_expires_at
        `, [hashKey(previous), hashKey(jti), hashKey(refresh)]);

        if (!result.rowCount) return res.sendStatus(401);

        const user = result.rows[0];
        const remaining = Math.max(
            0,
            Date.parse(user.refresh_expires_at) - Date.now()
        );

        const access = signAccessToken(user, remaining / 1000, jti);

        res.cookie(cookieName, refresh, {
            ...cookieOptions,
            maxAge: remaining
        });

        res.json({
            accessToken: access.token,
            expiresIn: access.expiresIn,
            user: publicUser(user)
        });
    });

    router.post('/logout', async (req, res) => {
        const refresh = refreshCookie(req);

        if (refresh) {
            await pool.query(
                'DELETE FROM portal_sessions WHERE refresh_hash = $1',
                [hashKey(refresh)]
            );
        }

        res.clearCookie(cookieName, cookieOptions);
        res.sendStatus(204);
    });

    router.use((error, req, res, next) => {
        console.error('Authentication error:', error.code);
        res.status(500).json({
            error: 'Authentication unavailable'
        });
    });

    return router;
}

// Accepts a portal JWT in "Authorization: Bearer <token>". The signature,
// issuer, audience and expiry are checked first; then the session must still
// exist, so sign-out and disabled accounts take effect immediately.
function authenticatePortalManager(pool) {
    return async (req, res, next) => {
        const match = (req.get('Authorization') || '')
            .match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/);

        if (!match) return res.sendStatus(401);

        try {
            const claims = verifyAccessToken(match[1]);

            if (!claims) return res.sendStatus(401);

            const result = await pool.query(`
                SELECT a.*
                FROM portal_sessions s
                JOIN portal_accounts a ON a.id = s.account_id
                WHERE s.access_hash = $1
                    AND s.account_id = $2
                    AND s.access_expires_at > NOW()
                    AND s.refresh_expires_at > NOW()
                    AND a.active = TRUE
            `, [hashKey(claims.jti), claims.sub]);

            if (!result.rowCount) return res.sendStatus(401);

            req.collectorManager = publicUser(result.rows[0]);
            next();
        } catch {
            res.sendStatus(503);
        }
    };
}

module.exports = {
    jwtSecret,
    hashPassword,
    ensurePortalAuthSchema,
    createPortalAuthRouter,
    authenticatePortalManager
};
