-- ============================================================
-- SEMF - Informasi kepegawaian untuk daftar pengguna
-- File ini AMAN dijalankan berulang.
-- Jalankan setelah 015_email_verification.sql.
-- ============================================================

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS employment_status VARCHAR(20),
    ADD COLUMN IF NOT EXISTS department         VARCHAR(100);

-- Default untuk akun baru yang dibuat langsung lewat SQL.
-- Kolom tetap nullable supaya admin bisa memilih "Belum diatur" dari UI.
ALTER TABLE users
    ALTER COLUMN employment_status SET DEFAULT 'tetap',
    ALTER COLUMN department         SET DEFAULT '-';

-- Akun yang sudah ada sebelum kolom ini ditambahkan dianggap karyawan tetap.
UPDATE users SET employment_status = 'tetap' WHERE employment_status IS NULL;
UPDATE users SET department = '-' WHERE department IS NULL OR btrim(department) = '';

ALTER TABLE users
    DROP CONSTRAINT IF EXISTS users_employment_status_check;

ALTER TABLE users
    ADD CONSTRAINT users_employment_status_check
    CHECK (employment_status IS NULL OR employment_status IN ('tetap', 'kontrak', 'magang', 'lainnya'));

-- ============================================================
-- Cek hasil:  \d users
-- ============================================================
