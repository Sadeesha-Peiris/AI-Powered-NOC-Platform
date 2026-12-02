const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function createDatabase(filename = ':memory:') {
    const db = new DatabaseSync(filename);

    const schema = fs.readFileSync(
        path.join(__dirname, '../database/monitoring-schema.sql'),
        'utf8'
    ).replace(/^\uFEFF/, '');

    db.exec(schema);
    db.exec('PRAGMA foreign_keys = ON');

    return db;
}

module.exports = { createDatabase };