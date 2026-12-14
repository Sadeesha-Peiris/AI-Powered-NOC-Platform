async function lockInventory(client, tenantId) {

    await client.query(`
        SELECT pg_advisory_xact_lock(
            hashtext('noc_inventory'),
            $1::integer
        )
    `, [tenantId]);
}

module.exports = { lockInventory };