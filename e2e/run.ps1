# 端到端测试：独立实例，不碰平时用的 data/ 与 8081 / 8099
#
# 起一套全新的：dev-server(8100) + 独立数据目录 data-e2e/ + expo web(8082)，
# 跑完自动清理。需要 dufs 已在 8091 提供测试片库（见 e2e/README.md）。
#
# 用法（Windows PowerShell）：
#   cd e2e; powershell -NoProfile -ExecutionPolicy Bypass -File .\run.ps1
param(
  [switch]$KeepRunning
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $repo 'data-e2e'

# 每次从空库开始
if (Test-Path $dataDir) { Remove-Item $dataDir -Recurse -Force }
New-Item -ItemType Directory -Force $dataDir | Out-Null

Write-Host '[1/4] 启动独立 dev-server (8100, data-e2e)'
$env:PORT = '8100'
$env:DATA_DIR = $dataDir
$api = Start-Process -FilePath 'pnpm' -ArgumentList 'exec', 'tsx', 'dev-server.ts' -WorkingDirectory $repo -PassThru -WindowStyle Hidden

Write-Host '[2/4] 启动独立 expo web (8082)'
$env:DEV_SERVER_URL = 'http://localhost:8100'
$env:BROWSER = 'none'
$web = Start-Process -FilePath 'pnpm' -ArgumentList 'exec', 'expo', 'start', '--web', '--port', '8082' -WorkingDirectory $repo -PassThru -WindowStyle Hidden

try {
  foreach ($probe in @('http://localhost:8100/healthz', 'http://localhost:8082/')) {
    $ok = $false

    for ($i = 0; $i -lt 90; $i += 1) {
      try {
        $null = Invoke-WebRequest -Uri $probe -TimeoutSec 3 -UseBasicParsing
        $ok = $true
        break
      } catch {
        Start-Sleep 2
      }
    }

    if (-not $ok) { throw "等不到 $probe" }
  }

  Write-Host '[3/4] 跑检查'
  $env:VP_BASE = 'http://localhost:8082'
  Push-Location $PSScriptRoot

  try {
    node run-real.mjs (Join-Path $repo '.e2e\real')
  } finally {
    Pop-Location
  }
} finally {
  if (-not $KeepRunning) {
    Write-Host '[4/4] 清理'

    foreach ($proc in @($web, $api)) {
      if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
    }

    # 只收拾本次起的进程：按命令行匹配，避免误杀平时用的 dev-server / metro
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -match 'dev-server\.ts|--port 8082|--port=8082' } |
      ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force } catch {} }

    # 只清测试用的库
    if (Test-Path $dataDir) { Remove-Item $dataDir -Recurse -Force -ErrorAction SilentlyContinue }
  }
}