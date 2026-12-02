PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS devices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    collector_id TEXT NOT NULL,
    name TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    device_type TEXT NOT NULL CHECK (
        device_type IN (
            'ROUTER', 'SWITCH', 'FIREWALL',
            'SERVER', 'OTHER'
        )
    ),
    status TEXT NOT NULL DEFAULT 'UNKNOWN'
        CHECK (status IN (
            'UP', 'DOWN', 'UNREACHABLE', 'UNKNOWN'
        )),
    last_checked_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (tenant_id, collector_id, name)
);

CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    device_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    check_type TEXT NOT NULL CHECK (
        check_type IN (
            'ICMP', 'SNMP', 'TCP', 'SSH',
            'HTTP', 'HTTPS', 'OTHER'
        )
    ),
    port INTEGER CHECK (port BETWEEN 1 AND 65535),
    status TEXT NOT NULL DEFAULT 'UNKNOWN'
        CHECK (status IN (
            'OK', 'WARNING', 'CRITICAL', 'UNKNOWN'
        )),
    plugin_output TEXT,
    last_checked_at TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY (device_id)
        REFERENCES devices(id) ON DELETE CASCADE,

    UNIQUE (device_id, name)
);

CREATE INDEX IF NOT EXISTS idx_devices_tenant
ON devices(tenant_id);

CREATE INDEX IF NOT EXISTS idx_services_device
ON services(device_id);