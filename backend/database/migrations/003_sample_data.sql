INSERT INTO power_meters (device_id, device_name, ip_address, port, location, status)
VALUES
    ('PM-001', 'Power Meter Lobby',  '192.168.1.101', 502, 'Lobby Gedung A', 'offline'),
    ('PM-002', 'Power Meter Server Room', '192.168.1.102', 502, 'Ruang Server', 'offline'),
    ('PM-003', 'Power Meter Kantin', '192.168.1.103', 502, 'Kantin Lt.1', 'offline')
ON CONFLICT (device_id) DO NOTHING;

INSERT INTO users (username, email, password_hash, role)
VALUES
    ('admin',    'admin@semf.test',    'placeholder_hash_ganti_nanti', 'admin'),
    ('operator_demo', 'operator@semf.test', 'placeholder_hash_ganti_nanti', 'operator'),
    ('viewer_demo',   'viewer@semf.test',   'placeholder_hash_ganti_nanti', 'viewer')
ON CONFLICT (username) DO NOTHING;

DO $$
DECLARE
    device RECORD;
    t TIMESTAMPTZ;
    base_arus DOUBLE PRECISION;
    base_tegangan DOUBLE PRECISION := 220;
    running_energy DOUBLE PRECISION;
BEGIN
    FOR device IN SELECT device_id FROM power_meters LOOP
        running_energy := 0;
        base_arus := 5 + random() * 10;

        t := now() - INTERVAL '6 hours';
        WHILE t <= now() LOOP
            running_energy := running_energy + (base_arus * base_tegangan / 1000.0 / 60.0);

            INSERT INTO energy_readings (time, device_id, arus, tegangan, daya, energy)
            VALUES (
                t,
                device.device_id,
                round((base_arus + (random() - 0.5) * 2)::numeric, 2),
                round((base_tegangan + (random() - 0.5) * 4)::numeric, 2),
                round((base_arus * base_tegangan + (random() - 0.5) * 50)::numeric, 2),
                round(running_energy::numeric, 4)
            );

            t := t + INTERVAL '1 minute';
        END LOOP;
    END LOOP;
END $$;

CALL refresh_continuous_aggregate('mv_energy_hourly', NULL, NULL);
CALL refresh_continuous_aggregate('mv_energy_daily', NULL, NULL);
