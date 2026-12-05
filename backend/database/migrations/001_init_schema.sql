CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE TABLE IF NOT EXISTS users (
    id                   SERIAL PRIMARY KEY,
    username             VARCHAR(50) UNIQUE NOT NULL,
    email                VARCHAR(100) UNIQUE NOT NULL,
    password_hash        VARCHAR(255) NOT NULL,
    role                 VARCHAR(20) NOT NULL DEFAULT 'viewer'
                         CHECK (role IN ('admin', 'operator', 'viewer')),
    reset_token          VARCHAR(255),
    reset_token_expiry   TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS power_meters (
    id               SERIAL PRIMARY KEY,
    device_id        VARCHAR(50) UNIQUE NOT NULL,
    device_name      VARCHAR(100),
    ip_address       VARCHAR(45) NOT NULL,
    port             INTEGER NOT NULL DEFAULT 502,
    virtual_id       INTEGER,
    register_address INTEGER,
    location         VARCHAR(150),
    status           VARCHAR(20) NOT NULL DEFAULT 'offline'
                     CHECK (status IN ('online', 'offline', 'error')),
    last_seen_at     TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS energy_readings (
    time          TIMESTAMPTZ NOT NULL,
    device_id     VARCHAR(50) NOT NULL REFERENCES power_meters(device_id),
    arus          DOUBLE PRECISION,
    tegangan      DOUBLE PRECISION,
    daya          DOUBLE PRECISION,
    energy        DOUBLE PRECISION,
    PRIMARY KEY (time, device_id)
);

SELECT create_hypertable(
    'energy_readings',
    'time',
    if_not_exists => TRUE,
    chunk_time_interval => INTERVAL '1 day'
);

CREATE INDEX IF NOT EXISTS idx_energy_readings_device
    ON energy_readings (device_id, time DESC);

CREATE TABLE IF NOT EXISTS forecast_results (
    id               SERIAL PRIMARY KEY,
    device_id        VARCHAR(50) NOT NULL REFERENCES power_meters(device_id),
    forecast_time    TIMESTAMPTZ NOT NULL,
    predicted_energy DOUBLE PRECISION NOT NULL,
    confidence       DOUBLE PRECISION,
    model_used       VARCHAR(30),
    generated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS anomaly_detections (
    id            SERIAL PRIMARY KEY,
    device_id     VARCHAR(50) NOT NULL REFERENCES power_meters(device_id),
    detected_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    anomaly_type  VARCHAR(50),
    severity      VARCHAR(20) DEFAULT 'medium'
                  CHECK (severity IN ('low', 'medium', 'high')),
    description   TEXT,
    is_notified   BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS maintenance_logs (
    id            SERIAL PRIMARY KEY,
    device_id     VARCHAR(50) NOT NULL REFERENCES power_meters(device_id),
    logged_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    event_type    VARCHAR(50),
    message       TEXT
);

SELECT add_retention_policy(
    'energy_readings',
    INTERVAL '6 months',
    if_not_exists => TRUE
);
