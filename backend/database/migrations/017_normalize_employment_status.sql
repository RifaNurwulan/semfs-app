-- ============================================================
-- SEMF - Normalisasi status kepegawaian lama agar sesuai API.
-- Aman dijalankan berulang. Jalankan setelah migration 016.
-- ============================================================

ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_employment_status_check;

UPDATE users
SET employment_status = CASE lower(btrim(employment_status))
    WHEN 'tetap' THEN 'tetap'
    WHEN 'karyawan tetap' THEN 'tetap'
    WHEN 'kontrak' THEN 'kontrak'
    WHEN 'karyawan kontrak' THEN 'kontrak'
    WHEN 'magang' THEN 'magang'
    WHEN 'karyawan magang' THEN 'magang'
    WHEN 'lainnya' THEN 'lainnya'
    ELSE 'lainnya'
END
WHERE employment_status IS NOT NULL
  AND employment_status NOT IN ('tetap', 'kontrak', 'magang', 'lainnya');

ALTER TABLE users
    ADD CONSTRAINT users_employment_status_check
    CHECK (employment_status IS NULL OR employment_status IN ('tetap', 'kontrak', 'magang', 'lainnya'));
