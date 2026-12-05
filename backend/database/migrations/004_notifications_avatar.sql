ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar             BYTEA;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_mime        VARCHAR(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_updated_at  TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token        VARCHAR(255);
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token_expiry TIMESTAMPTZ;

ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_users_reset_token ON users (reset_token) WHERE reset_token IS NOT NULL;

CREATE TABLE IF NOT EXISTS notifications (
    id          BIGSERIAL PRIMARY KEY,
    type        VARCHAR(30)  NOT NULL,
    severity    VARCHAR(10)  NOT NULL DEFAULT 'info'
                CHECK (severity IN ('info', 'warning', 'critical')),
    title       VARCHAR(150) NOT NULL,
    message     TEXT,
    device_id   VARCHAR(50)  REFERENCES power_meters(device_id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_created ON notifications (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_dedupe  ON notifications (device_id, type, created_at DESC);

CREATE TABLE IF NOT EXISTS notification_reads (
    notification_id BIGINT      NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
    user_id         INTEGER     NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    read_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (notification_id, user_id)
);

CREATE OR REPLACE FUNCTION notify_device_event() RETURNS TRIGGER AS $$
DECLARE
    v_name  TEXT;
    v_type  TEXT;
    v_sev   TEXT;
    v_title TEXT;
BEGIN
    IF NEW.event_type NOT IN ('disconnect', 'error', 'reconnect') THEN
        RETURN NEW;
    END IF;

    SELECT COALESCE(device_name, device_id) INTO v_name
    FROM power_meters WHERE device_id = NEW.device_id;

    IF NEW.event_type = 'disconnect' THEN
        v_type := 'device_offline'; v_sev := 'warning';  v_title := v_name || ' offline';
    ELSIF NEW.event_type = 'error' THEN
        v_type := 'device_error';   v_sev := 'critical'; v_title := v_name || ' mengalami error';
    ELSE
        v_type := 'device_online';  v_sev := 'info';     v_title := v_name || ' kembali online';
    END IF;

    IF EXISTS (
        SELECT 1 FROM notifications
        WHERE device_id = NEW.device_id AND type = v_type
          AND created_at > now() - INTERVAL '60 seconds'
    ) THEN
        RETURN NEW;
    END IF;

    INSERT INTO notifications (type, severity, title, message, device_id)
    VALUES (
        v_type, v_sev, v_title,
        CASE v_type
            WHEN 'device_offline' THEN 'Device tidak merespons. Sistem mencoba menyambung ulang secara otomatis.'
            WHEN 'device_error'   THEN 'Device melaporkan error. Periksa koneksi dan konfigurasi device.'
            ELSE 'Koneksi device pulih dan data kembali masuk.'
        END,
        NEW.device_id
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_maintenance_logs_notify ON maintenance_logs;
CREATE TRIGGER trg_maintenance_logs_notify
    AFTER INSERT ON maintenance_logs
    FOR EACH ROW EXECUTE FUNCTION notify_device_event();

CREATE OR REPLACE FUNCTION notify_anomaly() RETURNS TRIGGER AS $$
DECLARE
    v_name TEXT;
    v_sev  TEXT;
BEGIN
    SELECT COALESCE(device_name, device_id) INTO v_name
    FROM power_meters WHERE device_id = NEW.device_id;

    v_sev := CASE NEW.severity WHEN 'high' THEN 'critical' WHEN 'medium' THEN 'warning' ELSE 'info' END;

    INSERT INTO notifications (type, severity, title, message, device_id)
    VALUES (
        'anomaly', v_sev, 'Anomali pada ' || v_name,
        COALESCE(NEW.anomaly_type, 'anomali') || COALESCE(': ' || NEW.description, ''),
        NEW.device_id
    );

    NEW.is_notified := TRUE;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_anomaly_notify ON anomaly_detections;
CREATE TRIGGER trg_anomaly_notify
    BEFORE INSERT ON anomaly_detections
    FOR EACH ROW EXECUTE FUNCTION notify_anomaly();

CREATE TABLE IF NOT EXISTS support_requests (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    email       VARCHAR(100) NOT NULL,
    message     TEXT         NOT NULL,
    status      VARCHAR(12)  NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'resolved')),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_support_requests_created ON support_requests (created_at DESC);
