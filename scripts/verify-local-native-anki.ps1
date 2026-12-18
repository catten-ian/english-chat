param(
  [int]$AppPort = 0,
  [int]$SchedulerPort = 0,
  [int]$ShardCount = 0
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot ".." )).Path
$stamp = [Guid]::NewGuid().ToString("N")
$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ("ai-en-native-" + $stamp)
$dbPath = Join-Path $tempRoot "scheduler.db"
$appData = Join-Path $tempRoot "app"
if ($AppPort -eq 0) { $AppPort = 18091 + (Get-Random -Minimum 0 -Maximum 1000) }
if ($SchedulerPort -eq 0) { $SchedulerPort = $AppPort + 1 }
$secret = "local-" + $stamp
$schedulerProcess = $null
$appProcess = $null
$environmentNames = @(
  "AI_EN_SCHEDULER_PORT", "AI_EN_SCHEDULER_SECRET", "AI_EN_SCHEDULER_DB",
  "AI_EN_SCHEDULER_HOST", "AI_EN_SCHEDULER_PG_POOL_MAX",
  "AI_EN_SCHEDULER_SHARD_ROOT", "AI_EN_SCHEDULER_SHARD_COUNT",
  "AI_EN_SCHEDULER_URL", "AI_EN_SCHEDULER_DATABASE_URL",
  "AI_EN_SCHEDULER_TEST_DATABASE_URL", "AI_EN_DATA_DIR", "AI_EN_DB_PATH",
  "AI_EN_MUSIC_DIR", "AI_EN_ENV_FILE", "AI_EN_BACKUP_EXTRA_DIR",
  "AI_EN_BACKUP_INTERVAL_MIN", "AI_EN_SYNC_SECRET", "AI_EN_SYNC_PEER_URL",
  "MINIMAX_API_KEY", "ELEVEN_API_KEY", "MINIMAX_BASE", "DATABASE_URL",
  "PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD", "PGSERVICE",
  "PGSERVICEFILE", "PGPASSFILE", "PGOPTIONS", "PGSSLMODE",
  "PYTHONPATH", "PYTHONHOME", "PYTHONUSERBASE", "NODE_OPTIONS", "NODE_PATH",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY"
)
$previousEnvironment = @{}
foreach ($name in $environmentNames) {
  $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, "Process")
}

function Stop-LocalProcessTree($Process, [int]$Port) {
  if ($Process -and -not $Process.HasExited) {
    # Prefer the process handle we created; taskkill may be denied in managed
    # shells even when the child is ours. Fall back to the process tree kill.
    try { $Process.Kill() } catch {}
    try { $Process.WaitForExit(5000) } catch {}
    if (-not $Process.HasExited) {
      try { & taskkill.exe /PID $Process.Id /T /F | Out-Null } catch {}
      try { $Process.WaitForExit(5000) } catch {}
    }
  }
  for ($i = 0; $i -lt 40; $i++) {
    if (-not (Test-Listening $Port)) { return }
    Start-Sleep -Milliseconds 250
  }
  throw "Local service port $Port was not released after process shutdown"
}

function Get-Health([string]$Url) {
  $r = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 2
  if ($r.StatusCode -ne 200) { throw "Unexpected status $($r.StatusCode) from $Url" }
  return ($r.Content | ConvertFrom-Json)
}

function Test-Listening([int]$Port) {
  try {
    $connections = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction Stop)
    return $connections.Count -gt 0
  } catch {
    # Some managed Windows shells cannot query Get-NetTCPConnection. Do not
    # treat that access error as an empty result; use netstat as a read-only
    # fallback so cleanup cannot report a false release.
    $match = @(netstat -ano -p tcp 2>$null | Select-String ("127.0.0.1:{0}.*LISTENING|0.0.0.0:{0}.*LISTENING|\[::\]:{0}.*LISTENING" -f $Port))
    return $match.Count -gt 0
  }
}

function Invoke-Json([string]$Method, [string]$Url, [object]$Body = $null, [hashtable]$Headers = @{}) {
  $params = @{ Method = $Method; Uri = $Url; UseBasicParsing = $true; TimeoutSec = 5; Headers = $Headers }
  if ($null -ne $Body) {
    $params.ContentType = "application/json"
    $params.Body = ($Body | ConvertTo-Json -Depth 20 -Compress)
  }
  $response = Invoke-WebRequest @params
  if ($response.StatusCode -lt 200 -or $response.StatusCode -ge 300) {
    throw "Unexpected status $($response.StatusCode) from $Url"
  }
  return ($response.Content | ConvertFrom-Json)
}

try {
  $null = New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dbPath), $appData
  $python = (Get-Command python -ErrorAction Stop).Source
  $node = (Get-Command node -ErrorAction Stop).Source
  $env:AI_EN_SCHEDULER_PORT = "$SchedulerPort"
  $env:AI_EN_SCHEDULER_HOST = "127.0.0.1"
  $env:AI_EN_SCHEDULER_SECRET = $secret
  $env:AI_EN_SCHEDULER_DB = $dbPath
  # Force a disposable SQLite scheduler for this verifier even when the
  # caller's shell has a PostgreSQL DSN or libpq connection variables set.
  $env:AI_EN_SCHEDULER_DATABASE_URL = ""
  $env:AI_EN_SCHEDULER_TEST_DATABASE_URL = ""
$shardRoot = Join-Path $tempRoot "shards"
if ($ShardCount -gt 0) {
  $env:AI_EN_SCHEDULER_SHARD_ROOT = $shardRoot
  $env:AI_EN_SCHEDULER_SHARD_COUNT = "$ShardCount"
} else {
  Remove-Item Env:AI_EN_SCHEDULER_SHARD_ROOT -ErrorAction SilentlyContinue
  Remove-Item Env:AI_EN_SCHEDULER_SHARD_COUNT -ErrorAction SilentlyContinue
}
  $env:AI_EN_SCHEDULER_URL = "http://127.0.0.1:$SchedulerPort"
  $env:AI_EN_DATA_DIR = $appData
  $env:AI_EN_DB_PATH = Join-Path $appData "app.db"
  $env:AI_EN_MUSIC_DIR = Join-Path $appData "music"
  $env:AI_EN_ENV_FILE = Join-Path $appData ".env"
  $env:AI_EN_BACKUP_INTERVAL_MIN = "0"
  $env:AI_EN_SYNC_SECRET = ""
  $env:AI_EN_SYNC_PEER_URL = ""
  $env:MINIMAX_API_KEY = ""
  $env:ELEVEN_API_KEY = ""
  $env:MINIMAX_BASE = "http://127.0.0.1:9"
  Remove-Item Env:AI_EN_BACKUP_EXTRA_DIR -ErrorAction SilentlyContinue
  Remove-Item Env:DATABASE_URL, Env:PGHOST, Env:PGPORT, Env:PGDATABASE, Env:PGUSER, Env:PGPASSWORD, Env:PGSERVICE, Env:PGSERVICEFILE, Env:PGPASSFILE, Env:PGOPTIONS, Env:PGSSLMODE -ErrorAction SilentlyContinue
  Remove-Item Env:PYTHONHOME, Env:PYTHONUSERBASE, Env:NODE_OPTIONS, Env:NODE_PATH, Env:HTTP_PROXY, Env:HTTPS_PROXY, Env:ALL_PROXY -ErrorAction SilentlyContinue
  $env:NO_PROXY = "127.0.0.1,localhost,::1"
  # Use checked-in scheduler sources. The ignored scheduler_runtime copy is
  # a Python FSRS-3 artifact and must not shadow the FSRS-7 Node adapter.
  $env:PYTHONPATH = $root
  [ordered]@{
    event = "run_start"
    temp_root = $tempRoot
    app_port = $AppPort
    scheduler_port = $SchedulerPort
    shard_count = $ShardCount
  } | ConvertTo-Json -Compress | Write-Output
  $schedulerProcess = Start-Process -FilePath $python -WorkingDirectory $root -ArgumentList @("-m", "scheduler") -PassThru
  [ordered]@{ event = "process_started"; role = "scheduler"; pid = $schedulerProcess.Id; port = $SchedulerPort; temp_root = $tempRoot } | ConvertTo-Json -Compress | Write-Output
  for ($i = 0; $i -lt 40; $i++) {
    if ($schedulerProcess.HasExited) { throw "Scheduler exited before health check" }
    try { $scheduler = Get-Health "http://127.0.0.1:$SchedulerPort/health"; break } catch { Start-Sleep -Milliseconds 250 }
  }
  if (-not $scheduler) { throw "Scheduler did not become healthy" }
  $appProcess = Start-Process -FilePath $node -WorkingDirectory $root -ArgumentList @("server.js", "$AppPort") -PassThru
  [ordered]@{ event = "process_started"; role = "gateway"; pid = $appProcess.Id; port = $AppPort; temp_root = $tempRoot } | ConvertTo-Json -Compress | Write-Output

  $app = $null
  for ($i = 0; $i -lt 40; $i++) {
    if ($appProcess.HasExited) { throw "Application exited before health check" }
    try {
      $app = Get-Health "http://127.0.0.1:$AppPort/api/health"
      break
    } catch {
      Start-Sleep -Milliseconds 250
    }
  }
  if (-not $scheduler -or -not $app) {
    throw "Local services did not become healthy"
  }
  $appBase = "http://127.0.0.1:$AppPort"
  $login = Invoke-Json "POST" "$appBase/api/auth/login" @{ username = "test"; password = "test" }
  if (-not $login.token) { throw "Login did not return a token" }
  $auth = @{ Authorization = "Bearer $($login.token)" }
  $created = Invoke-Json "POST" "$appBase/api/native-anki/notes" @{ deck = "Native Verify"; fields = @{ Front = "native verify $stamp"; Back = "验证" } } $auth
  $cardId = $created.data.id
  if (-not $cardId) { throw "Card creation did not return a card id" }
  $due = Invoke-Json "POST" "$appBase/api/native-anki/cards/due" @{} $auth
  if (@($due.data).Count -ne 1 -or $due.data[0].id -ne $cardId) { throw "Due query did not return the created card" }
  $preview = Invoke-Json "POST" "$appBase/api/native-anki/cards/preview" @{ card_id = $cardId } $auth
  $ratings = @($preview.data.options.PSObject.Properties.Name)
  if (@("again", "hard", "good", "easy") | Where-Object { $_ -notin $ratings }) { throw "Preview did not expose all four ratings" }
  $answer = Invoke-Json "POST" "$appBase/api/native-anki/cards/$cardId/answer" @{ rating = "good"; event_id = "verify-$stamp" } $auth
  $replay = Invoke-Json "POST" "$appBase/api/native-anki/cards/$cardId/answer" @{ rating = "again"; event_id = "verify-$stamp" } $auth
  if (($answer | ConvertTo-Json -Depth 20 -Compress) -ne ($replay | ConvertTo-Json -Depth 20 -Compress)) { throw "Answer replay was not idempotent" }
  $bobLogin = Invoke-Json "POST" "$appBase/api/auth/login" @{ username = "catten"; password = "catten" }
  $bobAuth = @{ Authorization = "Bearer $($bobLogin.token)" }
  $bobDue = Invoke-Json "POST" "$appBase/api/native-anki/cards/due" @{} $bobAuth
  if (@($bobDue.data).Count -ne 0) { throw "User isolation failed: second user saw another user's card" }
  [ordered]@{
    ok = $true
    temp_root = $tempRoot
    gateway_pid = $appProcess.Id
    scheduler_pid = $schedulerProcess.Id
    app = "http://127.0.0.1:$AppPort"
    scheduler = "http://127.0.0.1:$SchedulerPort"
    app_health = $app
    scheduler_health = $scheduler
    dual_e2e = [ordered]@{
      user = "alice"
      card_id = $cardId
      due_count = @($due.data).Count
      preview_ratings = $ratings
      answer_replay_same = (($answer | ConvertTo-Json -Depth 20 -Compress) -eq ($replay | ConvertTo-Json -Depth 20 -Compress))
      isolated_user_due_count = @($bobDue.data).Count
    }
    storage_mode = $scheduler.storage_mode
    scaling_status = $scheduler.scaling_status
    app_listener_during_run = (Test-Listening $AppPort)
    scheduler_listener_during_run = (Test-Listening $SchedulerPort)
  } | ConvertTo-Json -Depth 8
} finally {
  $cleanupError = $null
  try { Stop-LocalProcessTree $appProcess $AppPort } catch { $cleanupError = $_ }
  try { Stop-LocalProcessTree $schedulerProcess $SchedulerPort } catch { if (-not $cleanupError) { $cleanupError = $_ } }
  $cleanup = [ordered]@{
    gateway_pid = if ($appProcess) { $appProcess.Id } else { $null }
    scheduler_pid = if ($schedulerProcess) { $schedulerProcess.Id } else { $null }
    gateway_process_exited = if ($appProcess) { $appProcess.HasExited } else { $true }
    scheduler_process_exited = if ($schedulerProcess) { $schedulerProcess.HasExited } else { $true }
    app_listener_after_stop = (Test-Listening $AppPort)
    scheduler_listener_after_stop = (Test-Listening $SchedulerPort)
  }
  if (-not $cleanupError -and $cleanup.gateway_process_exited -and $cleanup.scheduler_process_exited -and -not $cleanup.app_listener_after_stop -and -not $cleanup.scheduler_listener_after_stop) {
    Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
  $cleanup.temp_root = $tempRoot
  $cleanup.temp_root_removed = -not (Test-Path -LiteralPath $tempRoot)
  $cleanup | ConvertTo-Json
  foreach ($name in $environmentNames) {
    [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], "Process")
  }
  if ($cleanupError) { throw $cleanupError }
}
