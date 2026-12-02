BEGIN;

CREATE TABLE IF NOT EXISTS device_live_status (
    device_id BIGINT PRIMARY KEY
        REFERENCES devices(id) ON DELETE CASCADE,

    status TEXT NOT NULL
        CHECK (status IN (
            'UP', 'DOWN', 'UNREACHABLE',
            'PENDING', 'UNKNOWN'
        )),

    has_been_checked BOOLEAN NOT NULL,

    state_type TEXT
        CHECK (state_type IN ('SOFT', 'HARD')),

    current_attempt INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 0,

    last_check TIMESTAMPTZ,
    next_check TIMESTAMPTZ,

    plugin_output TEXT,

    latency DOUBLE PRECISION,
    execution_time DOUBLE PRECISION,

    collected_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS service_live_status (
    service_id BIGINT PRIMARY KEY
        REFERENCES services(id) ON DELETE CASCADE,

    status TEXT NOT NULL
        CHECK (status IN (
            'OK', 'WARNING', 'CRITICAL',
            'UNKNOWN', 'PENDING'
        )),

    has_been_checked BOOLEAN NOT NULL,

    state_type TEXT
        CHECK (state_type IN ('SOFT', 'HARD')),

    current_attempt INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 0,

    last_check TIMESTAMPTZ,
    next_check TIMESTAMPTZ,

    plugin_output TEXT,

    latency DOUBLE PRECISION,
    execution_time DOUBLE PRECISION,

    collected_at TIMESTAMPTZ NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS collector_heartbeat (
    tenant_id BIGINT NOT NULL,
    collector_id TEXT NOT NULL,

    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_collected_at TIMESTAMPTZ NOT NULL,

    host_count INTEGER NOT NULL DEFAULT 0,
    service_count INTEGER NOT NULL DEFAULT 0,

    matched_host_count INTEGER NOT NULL DEFAULT 0,
    matched_service_count INTEGER NOT NULL DEFAULT 0,

    PRIMARY KEY (tenant_id, collector_id)
);

COMMIT;