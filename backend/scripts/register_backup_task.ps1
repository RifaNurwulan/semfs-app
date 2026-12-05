param(
  [string]$TaskName = "SEMF-DailyBackup",
  [string]$ScriptPath = (Join-Path $PSScriptRoot "backup_db.ps1"),
  [string]$StartTime = "02:00"
)

$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$ScriptPath`""
$trigger = New-ScheduledTaskTrigger -Daily -At $StartTime
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Description "Backup harian database SEMF dengan retensi 7 hari" -Force
