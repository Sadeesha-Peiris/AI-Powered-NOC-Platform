const crypto = require('node:crypto');
const { pool } = require('./postgres');
const { hashPassword, ensurePortalAuthSchema } = require('./portal-auth');

const accounts = {
    admin: ['usr-01', 'NOC Admin', 'admin@innovera.online'],
    engineer: ['usr-02', 'Ops Engineer 01', 'perera@innovera.online'],
    viewer: ['usr-03', 'Operations Lead', 'lead@innovera.online']
};

async function run() {
    let raw = '';

    for await (const chunk of process.stdin) raw += chunk;

    const { role, password } = JSON.parse(raw);
    const account = accounts[role];

    if (!account || typeof password !== 'string' ||
        password.length < 12 || password.length > 256) {
        throw new Error('Invalid role or password length');
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = await hashPassword(password, salt);

    await ensurePortalAuthSchema(pool);

    await pool.query(`
        INSERT INTO portal_accounts
            (id, tenant_id, name, email, role, password_hash, password_salt)
        VALUES ($1, 1, $2, $3, $4, $5, $6)
        ON CONFLICT (id) DO UPDATE SET
            password_hash = EXCLUDED.password_hash,
            password_salt = EXCLUDED.password_salt
    `, [...account, role, hash, salt]);

    await pool.query(
        'DELETE FROM portal_sessions WHERE account_id = $1',
        [account[0]]
    );

    console.log('Account configured:', account[2]);
}

run().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
}).finally(() => pool.end());
