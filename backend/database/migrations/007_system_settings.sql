CREATE TABLE IF NOT EXISTS system_settings (
    id         SMALLINT     PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    timezone   VARCHAR(30)  NOT NULL DEFAULT 'Asia/Jakarta'
               CHECK (timezone IN ('Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura', 'UTC')),
    language   VARCHAR(2)   NOT NULL DEFAULT 'id'
               CHECK (language IN ('id', 'en')),
    updated_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

INSERT INTO system_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;
