param(
  [string]$DatabaseUrl = $env:DATABASE_URL,
  [string]$BackupDir = "backups",
  [int]$RetentionDays = 7
)

if (-not $DatabaseUrl) {
  throw "DATABASE_URL belum diset."
}

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$file = Join-Path $BackupDir "semfs_db-$timestamp.sql"

pg_dump --dbname="$DatabaseUrl" --file="$file"
if ($LASTEXITCODE -ne 0) {
  throw "pg_dump gagal."
}

Get-ChildItem -Path $BackupDir -Filter "semfs_db-*.sql" -File |
  Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$RetentionDays) } |
  Remove-Item -Force
