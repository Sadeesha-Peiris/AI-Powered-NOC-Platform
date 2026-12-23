CREATE TABLE IF NOT EXISTS device_performance_sources (
    device_id BIGINT PRIMARY KEY
        REFERENCES devices(id) ON DELETE CASCADE,

    target_address TEXT,

    snmp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    netdata_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    node_enabled BOOLEAN NOT NULL DEFAULT FALSE,

    snmp_port INTEGER NOT NULL DEFAULT 161
        CHECK (snmp_port BETWEEN 1 AND 65535),

    netdata_port INTEGER NOT NULL DEFAULT 19999
        CHECK (netdata_port BETWEEN 1 AND 65535),

    node_port INTEGER NOT NULL DEFAULT 9100
        CHECK (node_port BETWEEN 1 AND 65535),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
