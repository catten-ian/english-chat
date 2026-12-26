param(
  [int]$AppPort = 8091,
  [int]$SchedulerPort = 8092,
  [string]$SchedulerSecret = "local-development-secret",
  [string]$DbPath = "",
  [string]$AppDataDir = "",
  [string]$SchedulerDatabaseUrl = "",
  [string]$ShardRoot = "",
  [int]$ShardCount = 0
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot ".." )).Path
if ([string]::IsNullOrWhiteSpace($DbPath)) {
  $DbPath = Join-Path $root "data\scheduler-local.db"
}
if ([string]::IsNullOrWhiteSpace($AppDataDir)) {
  $AppDataDir = Join-Path $root "data\native-local-app"
}
if (-not [string]::IsNullOrWhiteSpace($SchedulerDatabaseUrl) -and
    (-not [string]::IsNullOrWhiteSpace($ShardRoot) -or $ShardCount -gt 0)) {
  throw "Choose PostgreSQL or SQLite sharding, not both"
}
$null = New-Item -ItemType Directory -Force -Path (Split-Path -Parent $DbPath), $AppDataDir
$python = (Get-Command python -ErrorAction Stop).Source
$node = (Get-Command node -ErrorAction Stop).Source
$environmentNames = @(
  "AI_EN_SCHEDULER_PORT", "AI_EN_SCHEDULER_SECRET", "AI_EN_SCHEDULER_DB",
  "AI_EN_SCHEDULER_HOST", "AI_EN_SCHEDULER_DATABASE_URL", "AI_EN_SCHEDULER_SHARD_ROOT",
  "AI_EN_SCHEDULER_SHARD_COUNT", "AI_EN_SCHEDULER_URL",
  "AI_EN_DATA_DIR", "AI_EN_DB_PATH", "AI_EN_MUSIC_DIR", "PYTHONPATH"
)
$previousEnvironment = @{}
foreach ($name in $environmentNames) {
  $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, "Process")
}
$env:AI_EN_SCHEDULER_PORT = "$SchedulerPort"
$env:AI_EN_SCHEDULER_HOST = "127.0.0.1"
$env:AI_EN_SCHEDULER_SECRET = $SchedulerSecret
$env:AI_EN_SCHEDULER_DB = $DbPath
$env:AI_EN_SCHEDULER_DATABASE_URL = $SchedulerDatabaseUrl
if (-not [string]::IsNullOrWhiteSpace($SchedulerDatabaseUrl)) {
  Remove-Item Env:AI_EN_SCHEDULER_SHARD_ROOT -ErrorAction SilentlyContinue
  Remove-Item Env:AI_EN_SCHEDULER_SHARD_COUNT -ErrorAction SilentlyContinue
} elseif ([string]::IsNullOrWhiteSpace($ShardRoot) -or $ShardCount -le 0) {
  Remove-Item Env:AI_EN_SCHEDULER_SHARD_ROOT -ErrorAction SilentlyContinue
  Remove-Item Env:AI_EN_SCHEDULER_SHARD_COUNT -ErrorAction SilentlyContinue
} else {
  $env:AI_EN_SCHEDULER_SHARD_ROOT = $ShardRoot
  $env:AI_EN_SCHEDULER_SHARD_COUNT = "$ShardCount"
}
$env:AI_EN_SCHEDULER_URL = "http://127.0.0.1:$SchedulerPort"
$env:AI_EN_DATA_DIR = $AppDataDir
$env:AI_EN_DB_PATH = Join-Path $AppDataDir "app.db"
$env:AI_EN_MUSIC_DIR = Join-Path $AppDataDir "music"
# The checked-in scheduler source owns the adapter; the ignored legacy runtime
# contains the old Python FSRS package and must not shadow FSRS-7 changes.
$env:PYTHONPATH = $root

function Wait-Healthy([string]$Url, [hashtable]$Headers = @{}) {
  for ($i = 0; $i -lt 40; $i++) {
    try {
      $r = Invoke-WebRequest -UseBasicParsing -Uri $Url -Headers $Headers -TimeoutSec 1
      if ($r.StatusCode -eq 200) { return }
    } catch {}
    Start-Sleep -Milliseconds 250
  }
  throw "Service did not become healthy: $Url"
}

$scheduler = $null
$app = $null

function Test-Listening([int]$Port) {
  try {
    return @((Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop)).Count -gt 0
  } catch {
    $matches = @(netstat -ano -p tcp 2>$null | Select-String ("127.0.0.1:{0}.*LISTENING|0.0.0.0:{0}.*LISTENING|\[::\]:{0}.*LISTENING" -f $Port))
    return $matches.Count -gt 0
  }
}

function Wait-PortReleased([int]$Port) {
  for ($i = 0; $i -lt 40; $i++) {
    if (-not (Test-Listening $Port)) { return $true }
    Start-Sleep -Milliseconds 250
  }
  return $false
}

function Stop-LocalProcess($Process, [int]$Port, [string]$Role) {
  if ($Process -and -not $Process.HasExited) {
    # Start-Process creates a separate child process; stopping only this
    # PowerShell handle can leave node/python alive after the launcher exits.
    # taskkill targets this exact PID and its descendants, never all runtimes.
    try { $Process.Kill() } catch {}
    try { $Process.WaitForExit(5000) } catch {}
    if (-not $Process.HasExited) {
      try { & taskkill.exe /PID $Process.Id /T /F | Out-Null } catch {}
      try { $Process.WaitForExit(5000) } catch {}
    }
  }
  if ($Port -gt 0 -and -not (Wait-PortReleased $Port)) {
    throw "Local service port $Port was not released after process shutdown"
  }
  Write-Host (ConvertTo-Json -Compress ([ordered]@{
    event = "process_stopped"
    role = $Role
    pid = if ($Process) { $Process.Id } else { $null }
    process_exited = if ($Process) { $Process.HasExited } else { $true }
    port = $Port
    listener_after_stop = if ($Port -gt 0) { (Test-Listening $Port) } else { $false }
  }))
}

try {
  $scheduler = Start-Process -FilePath $python -WorkingDirectory $root -ArgumentList @("-m", "scheduler") -PassThru
  Write-Host (ConvertTo-Json -Compress ([ordered]@{ event = "process_started"; role = "scheduler"; pid = $scheduler.Id; port = $SchedulerPort; db = $DbPath }))
  Wait-Healthy "http://127.0.0.1:$SchedulerPort/health"
  $app = Start-Process -FilePath $node -WorkingDirectory $root -ArgumentList @("server.js", "$AppPort") -PassThru
  Write-Host (ConvertTo-Json -Compress ([ordered]@{ event = "process_started"; role = "gateway"; pid = $app.Id; port = $AppPort; data_dir = $AppDataDir }))
  try {
    Wait-Healthy "http://127.0.0.1:$AppPort/api/health"
    Write-Host "Local services are healthy. App: http://127.0.0.1:$AppPort  Scheduler: http://127.0.0.1:$SchedulerPort"
    Write-Host "Press Ctrl+C to stop both services."
    while (-not $scheduler.HasExited -and -not $app.HasExited) {
      Start-Sleep -Milliseconds 250
    }
  } finally {
    Stop-LocalProcess $app $AppPort "gateway"
  }
} finally {
  try {
    Stop-LocalProcess $scheduler $SchedulerPort "scheduler"
  } finally {
    foreach ($name in $environmentNames) {
      [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], "Process")
    }
  }
}
