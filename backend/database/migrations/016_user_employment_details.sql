ALTER TABLE users
    ADD COLUMN IF NOT EXISTS employment_status VARCHAR(20),
    ADD COLUMN IF NOT EXISTS department VARCHAR(100);

ALTER TABLE users
    ALTER COLUMN employment_status SET DEFAULT 'tetap',
    ALTER COLUMN department SET DEFAULT '-';

UPDATE users
SET employment_status = 'tetap'
WHERE employment_status IS NULL;

UPDATE users
SET department = '-'
WHERE department IS NULL OR btrim(department) = '';
