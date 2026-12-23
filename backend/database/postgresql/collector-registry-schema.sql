CREATE TABLE IF NOT EXISTS collector_registry (
    tenant_id BIGINT NOT NULL,
    collector_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    key_hash TEXT NOT NULL UNIQUE,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (tenant_id, collector_id),

    CHECK (key_hash ~ '^[a-f0-9]{64}$')
);
