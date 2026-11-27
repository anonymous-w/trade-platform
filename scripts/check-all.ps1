# Runs every automated check before a release (developer tool, not for daily operation):
#   frontend: format, strict type check, screen tests (Playwright, mocked API)
#   backend:  unit tests and API tests against a throwaway in-memory PostgreSQL
# Usage (PowerShell, from anywhere):  powershell -ExecutionPolicy Bypass -File scripts\check-all.ps1
# Nothing here touches the running system or its data.
$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
$Results = [ordered]@{}

function Step([string]$Name, [scriptblock]$Command) {
  Write-Host ''
  Write-Host "=== $Name" -ForegroundColor Cyan
  & $Command
  $Results[$Name] = ($LASTEXITCODE -eq 0)
}

Push-Location (Join-Path $Root 'frontend')
try {
  if (-not (Test-Path 'node_modules')) { Step 'frontend: install (npm ci)' { npm ci --no-audit --no-fund } }
  Step 'frontend: format (Prettier)' { npx prettier --check src }
  Step 'frontend: production build (types + Vite)' { npm run build }
  Step 'frontend: screen tests (Playwright)' { npx playwright test --reporter=line }
} finally { Pop-Location }

$Compose = Join-Path $Root 'tests\integration\compose.backend-it.yml'
try {
  Step 'backend: unit + API tests' { docker compose -f $Compose run --rm it }
} finally {
  # The test database lives in memory; stopping it discards everything.
  docker compose -f $Compose down 2>$null | Out-Null
}

Write-Host ''
Write-Host '=== Summary' -ForegroundColor Cyan
$Failed = 0
foreach ($Item in $Results.GetEnumerator()) {
  if ($Item.Value) { Write-Host ("  OK      " + $Item.Key) -ForegroundColor Green }
  else { Write-Host ("  FAILED  " + $Item.Key) -ForegroundColor Red; $Failed++ }
}
if ($Failed) { exit 1 } else { Write-Host '  All checks passed.' -ForegroundColor Green; exit 0 }
