const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function createDatabase(filename = ':memory:') {

    const db = new DatabaseSync(filename);

    db.exec('PRAGMA foreign_keys = ON');

    const schemas = [
        'monitoring-schema.sql',
        'alert-schema.sql'
    ];

    for (const schemaFile of schemas) {

        const schema = fs.readFileSync(
            path.join(__dirname, '../database', schemaFile),
            'utf8'
        ).replace(/^\uFEFF/, '');

        db.exec(schema);
    }

    return db;
}

module.exports = { createDatabase };