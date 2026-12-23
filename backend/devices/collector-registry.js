const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

function hashKey(key) {
    return crypto.createHash('sha256')
        .update(key)
        .digest('hex');
}

async function ensureCollectorRegistry(pool) {
    const sql = fs.readFileSync(
        path.join(
            __dirname,
            '../database/postgresql/collector-registry-schema.sql'
        ),
        'utf8'
    );

    await pool.query(sql);
}

async function bootstrapLegacyCollector(pool, key) {
    await pool.query(`
        INSERT INTO collector_registry
            (tenant_id, collector_id, display_name, key_hash)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (tenant_id, collector_id) DO NOTHING
    `, [1, 'nocserver', 'nocserver', hashKey(key)]);
}

function authenticateCollector(pool) {
    return async (req, res, next) => {
        const key = req.get('X-Collector-Key') || '';

        if (!/^[a-f0-9]{64}$/.test(key)) {
            return res.status(401).json({
                error: 'Invalid collector authentication'
            });
        }

        try {
            const result = await pool.query(`
                SELECT tenant_id, collector_id
                FROM collector_registry
                WHERE key_hash = $1 AND enabled = TRUE
            `, [hashKey(key)]);

            if (result.rowCount !== 1) {
                return res.status(401).json({
                    error: 'Invalid collector authentication'
                });
            }

            req.collector = {
                tenantId: Number(result.rows[0].tenant_id),
                collectorId: result.rows[0].collector_id
            };

            next();
        } catch {
            res.status(503).json({
                error: 'Collector authentication unavailable'
            });
        }
    };
}

module.exports = {
    hashKey,
    ensureCollectorRegistry,
    bootstrapLegacyCollector,
    authenticateCollector
};
