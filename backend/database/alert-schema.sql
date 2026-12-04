PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    device_id INTEGER NOT NULL,
    title TEXT NOT NULL,

    severity TEXT NOT NULL CHECK (
        severity IN (
            'INFO', 'WARNING', 'CRITICAL', 'UNKNOWN'
        )
    ),

    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (
        status IN (
            'OPEN', 'ACKNOWLEDGED',
            'IN_PROGRESS', 'RESOLVED'
        )
    ),

    opened_at TEXT NOT NULL,
    last_event_at TEXT NOT NULL,
    resolved_at TEXT,

    FOREIGN KEY (device_id)
        REFERENCES devices(id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL,
    collector_id TEXT NOT NULL,
    event_id TEXT NOT NULL,
    source_incident_id TEXT NOT NULL,
    device_id INTEGER NOT NULL,
    service_id INTEGER,
    incident_id INTEGER NOT NULL,

    object_type TEXT NOT NULL CHECK (
        object_type IN ('HOST', 'SERVICE')
    ),

    event_type TEXT NOT NULL CHECK (
        event_type IN (
            'PROBLEM', 'STATE_CHANGE', 'RECOVERY'
        )
    ),

    severity TEXT NOT NULL,
    previous_state TEXT,
    current_state TEXT NOT NULL,
    plugin_output TEXT,

    occurred_at TEXT NOT NULL,
    received_at TEXT DEFAULT CURRENT_TIMESTAMP,
    raw_payload TEXT NOT NULL,

    FOREIGN KEY (device_id)
        REFERENCES devices(id) ON DELETE RESTRICT,

    FOREIGN KEY (service_id)
        REFERENCES services(id) ON DELETE RESTRICT,

    FOREIGN KEY (incident_id)
        REFERENCES incidents(id) ON DELETE RESTRICT,

    UNIQUE (tenant_id, collector_id, event_id)
);

CREATE INDEX IF NOT EXISTS idx_alerts_device
ON alerts(tenant_id, device_id);

CREATE INDEX IF NOT EXISTS idx_alerts_incident
ON alerts(incident_id);

CREATE INDEX IF NOT EXISTS idx_alerts_source_incident
ON alerts(
    tenant_id, collector_id, source_incident_id
);

CREATE INDEX IF NOT EXISTS idx_incidents_grouping
ON incidents(
    tenant_id, device_id, status, last_event_at
);