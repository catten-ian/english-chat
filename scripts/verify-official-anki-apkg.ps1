param(
  [string]$AnkiPython = "",
  [string]$AnkiSource = "F:\my_doc\code\toki\anki-25.09.2"
)

$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot ".." )).Path
if (-not (Test-Path -LiteralPath (Join-Path $AnkiSource ".version"))) {
  throw "Official Anki source was not found: $AnkiSource"
}

$tempRoot = Join-Path ([IO.Path]::GetTempPath()) ("ai-en-official-anki-" + [Guid]::NewGuid().ToString("N"))
$venv = Join-Path $tempRoot "venv"
$output = Join-Path $tempRoot "output"
$script = Join-Path $root "scripts\verify-official-anki-apkg.py"

try {
  $null = New-Item -ItemType Directory -Force -Path $tempRoot, $output
  if ([string]::IsNullOrWhiteSpace($AnkiPython)) {
    $uv = (Get-Command uv -ErrorAction Stop).Source
    $env:UV_CACHE_DIR = Join-Path $tempRoot "uv-cache"
    & $uv venv --python 3.9 $venv
    $AnkiPython = Join-Path $venv "Scripts\python.exe"
    & $uv pip install --python $AnkiPython "anki==25.09.2" "fsrs>=3.1,<4"
  }
  if (-not (Test-Path -LiteralPath $AnkiPython)) {
    throw "Anki Python interpreter was not found: $AnkiPython"
  }
  & $AnkiPython $script --app-root $root --anki-source $AnkiSource --output-dir $output
  if ($LASTEXITCODE -ne 0) { throw "Official Anki package verification failed ($LASTEXITCODE)" }
}
finally {
  Remove-Item Env:UV_CACHE_DIR -ErrorAction SilentlyContinue
  if (Test-Path -LiteralPath $tempRoot) {
    Remove-Item -LiteralPath $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
  }
}
