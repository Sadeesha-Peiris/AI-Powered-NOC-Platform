ALTER TABLE devices
ADD COLUMN IF NOT EXISTS check_interval_seconds
INTEGER NOT NULL DEFAULT 60
CHECK (check_interval_seconds BETWEEN 10 AND 86400);

ALTER TABLE devices
ADD COLUMN IF NOT EXISTS retry_interval_seconds
INTEGER NOT NULL DEFAULT 60
CHECK (retry_interval_seconds BETWEEN 10 AND 3600);

ALTER TABLE devices
ADD COLUMN IF NOT EXISTS max_check_attempts
INTEGER NOT NULL DEFAULT 3
CHECK (max_check_attempts BETWEEN 1 AND 20);


ALTER TABLE services
ADD COLUMN IF NOT EXISTS check_interval_seconds
INTEGER
CHECK (check_interval_seconds BETWEEN 10 AND 86400);

ALTER TABLE services
ADD COLUMN IF NOT EXISTS retry_interval_seconds
INTEGER
CHECK (retry_interval_seconds BETWEEN 10 AND 3600);

ALTER TABLE services
ADD COLUMN IF NOT EXISTS max_check_attempts
INTEGER
CHECK (max_check_attempts BETWEEN 1 AND 20);