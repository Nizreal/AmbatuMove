[CmdletBinding()]
param(
    [Parameter(Position = 0)][string]$Command = '',
    [Parameter(Position = 1)][string]$Arg1 = ''
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$publicApi = if ($env:AMBATUMOVE_PUBLIC_API) { $env:AMBATUMOVE_PUBLIC_API } else { 'https://nizdri.stei.fun' }
$integrationApi = if ($env:AMBATUMOVE_INTEGRATION_API) { $env:AMBATUMOVE_INTEGRATION_API } else { 'https://integration.nizreal.my.id' }

function Show-Help {
    Write-Host @"
AmbatuMove Laptop Dev, Demo & Release Helper (scripts/am.ps1)

Usage:
  .\scripts\am.ps1                     Launch interactive menu
  .\scripts\am.ps1 <command> [arg]     Run a command directly

Commands:
  help                 Show this help message
  demo                 Run live end-to-end checks (STB + Integration Worker + Partners)
  test                 Run backend Go tests, mobile typecheck + Jest tests, and worker typecheck
  web [prod|local]     Start Expo web preview on port 18082 (default: prod)
  backend              Start local Go backend on http://127.0.0.1:18080
  release <version>    Push main, tag <version> (e.g. v0.1.15), and push tag to trigger CI Release
  worker-deploy        Typecheck and deploy integration/ Cloudflare Worker
  smoke                Run scripts/smoke-test.py against https://nizdri.stei.fun

Examples:
  .\scripts\am.ps1 demo
  .\scripts\am.ps1 test
  .\scripts\am.ps1 web local
  .\scripts\am.ps1 release v0.1.15
"@
}

function Invoke-Check([string]$Label, [string]$Method, [string]$Url, [string]$Body = '') {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        if ($Body) {
            $res = Invoke-WebRequest -Uri $Url -Method $Method -ContentType 'application/json' -Body $Body -UseBasicParsing -TimeoutSec 12
        } else {
            $res = Invoke-WebRequest -Uri $Url -Method $Method -UseBasicParsing -TimeoutSec 12
        }
        $sw.Stop()
        Write-Host ("[PASS] {0,-34} HTTP {1} ({2} ms)" -f $Label, $res.StatusCode, $sw.ElapsedMilliseconds) -ForegroundColor Green
        return $true
    } catch {
        $sw.Stop()
        $code = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 'ERR' }
        Write-Host ("[FAIL] {0,-34} HTTP {1} ({2} ms)" -f $Label, $code, $sw.ElapsedMilliseconds) -ForegroundColor Red
        return $false
    }
}

function Invoke-Demo {
    Write-Host "=== AmbatuMove Live Demo Checks ===" -ForegroundColor Cyan
    $ok = $true
    $ok = (Invoke-Check "STB /health" GET "$publicApi/health") -and $ok
    $ok = (Invoke-Check "STB /ready" GET "$publicApi/ready") -and $ok
    $ok = (Invoke-Check "STB /gyms" GET "$publicApi/api/v1/gyms") -and $ok
    $ok = (Invoke-Check "STB /exercises" GET "$publicApi/api/v1/exercises?limit=1") -and $ok
    $ok = (Invoke-Check "STB /workouts/generate" POST "$publicApi/api/v1/workouts/generate" '{"goal":"strength","workout_type":"strength","duration_minutes":30,"experience_level":"beginner","environment":"gym","equipment_source":"assumed_common_gym","save":false,"seed":42}') -and $ok
    $ok = (Invoke-Check "Integration /health" GET "$integrationApi/health") -and $ok
    $ok = (Invoke-Check "Integration /docs" GET "$integrationApi/docs") -and $ok
    $ok = (Invoke-Check "AmbatuNourish generic-estimate" POST "$integrationApi/api/v1/nutrition/products/generic-estimate" '{"query":"Mi Kocok"}') -and $ok
    $ok = (Invoke-Check "AmbatuFit professionals" GET "$integrationApi/api/v1/professionals?specialty=doctor") -and $ok
    $ok = (Invoke-Check "Combined post-workout-nutrition" POST "$integrationApi/api/v1/combined/post-workout-nutrition" '{"activity":"walking","intensity":"moderate","duration_minutes":30,"weight_kg":70,"query":"Mi Kocok"}') -and $ok
    $ok = (Invoke-Check "Combined safe-workout-guidance" POST "$integrationApi/api/v1/combined/safe-workout-guidance" '{"symptom":"nyeri lutut ringan","goal":"strength","workout_type":"strength","duration_minutes":30,"experience_level":"beginner","environment":"gym","equipment_source":"assumed_common_gym"}') -and $ok
    if (-not $ok) { exit 1 }
}

function Get-GoExe {
    $go = Get-Command go -ErrorAction SilentlyContinue
    if ($go) { return $go.Source }
    $bundled = Join-Path $repoRoot '.tools\go\go\bin\go.exe'
    if (Test-Path $bundled) { return $bundled }
    throw 'Go executable not found.'
}

function Invoke-Tests {
    $goExe = Get-GoExe
    Write-Host "=== Backend Go vet & test ===" -ForegroundColor Cyan
    Push-Location (Join-Path $repoRoot 'backend')
    try {
        & $goExe vet ./...
        if ($LASTEXITCODE -ne 0) { throw 'go vet failed.' }
        & $goExe test ./...
        if ($LASTEXITCODE -ne 0) { throw 'go test failed.' }
    } finally { Pop-Location }

    Write-Host "=== Mobile typecheck & test ===" -ForegroundColor Cyan
    Push-Location (Join-Path $repoRoot 'mobile')
    try {
        npm run typecheck
        if ($LASTEXITCODE -ne 0) { throw 'mobile typecheck failed.' }
        npm test
        if ($LASTEXITCODE -ne 0) { throw 'mobile test failed.' }
    } finally { Pop-Location }

    Write-Host "=== Integration Worker typecheck ===" -ForegroundColor Cyan
    Push-Location (Join-Path $repoRoot 'integration')
    try {
        npm run typecheck
        if ($LASTEXITCODE -ne 0) { throw 'integration typecheck failed.' }
    } finally { Pop-Location }
}

function Start-WebPreview([string]$Mode = 'prod') {
    Push-Location (Join-Path $repoRoot 'mobile')
    try {
        if ($Mode -eq 'local') {
            $env:EXPO_PUBLIC_AMBATUMOVE_API_URL = 'http://127.0.0.1:18080/api/v1'
        } else {
            Remove-Item Env:EXPO_PUBLIC_AMBATUMOVE_API_URL -ErrorAction SilentlyContinue
        }
        npx expo start --web --port 18082
    } finally { Pop-Location }
}

function Start-LocalBackend {
    $goExe = Get-GoExe
    Push-Location (Join-Path $repoRoot 'backend')
    try {
        $env:HTTP_ADDR = '127.0.0.1:18080'
        & $goExe run ./cmd/server serve
    } finally { Pop-Location }
}

function Invoke-Release([string]$Version) {
    if ($Version -notmatch '^v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$') {
        throw "Version must be semantic (e.g. v0.1.15); got '$Version'."
    }
    Push-Location $repoRoot
    try {
        $dirty = git status --porcelain
        if ($dirty) { throw 'Working tree has uncommitted changes; commit or stash before tagging a release.' }
        git push origin main
        if ($LASTEXITCODE -ne 0) { throw 'git push origin main failed.' }
        git tag $Version
        if ($LASTEXITCODE -ne 0) { throw "git tag $Version failed." }
        git push origin $Version
        if ($LASTEXITCODE -ne 0) { throw "git push origin $Version failed." }
        Write-Host "Tagged and pushed $Version. Watch GitHub Actions -> Release to finish before deploying on STB." -ForegroundColor Green
    } finally { Pop-Location }
}

function Deploy-Worker {
    Push-Location (Join-Path $repoRoot 'integration')
    try {
        npm run typecheck
        if ($LASTEXITCODE -ne 0) { throw 'worker typecheck failed.' }
        npx wrangler deploy
        if ($LASTEXITCODE -ne 0) { throw 'wrangler deploy failed.' }
    } finally { Pop-Location }
}

function Invoke-Smoke {
    Push-Location $repoRoot
    try {
        python scripts/smoke-test.py --base $publicApi
    } finally { Pop-Location }
}

function Show-Menu {
    while ($true) {
        Write-Host ""
        Write-Host "=== AmbatuMove Dev & Demo Menu ===" -ForegroundColor Cyan
        Write-Host "1) Live demo checks (STB + Integration Worker + Partners)"
        Write-Host "2) Run all tests (Go + Mobile + Worker)"
        Write-Host "3) Start Expo Web (against live STB)"
        Write-Host "4) Start Expo Web (against local backend :18080)"
        Write-Host "5) Start local Go backend (:18080)"
        Write-Host "6) Tag & push GitHub Release"
        Write-Host "7) Deploy Cloudflare Integration Worker"
        Write-Host "8) Run Python smoke-test against STB"
        Write-Host "0) Exit"
        $choice = Read-Host "Choose [0-8]"
        switch ($choice) {
            '1' { Invoke-Demo }
            '2' { Invoke-Tests }
            '3' { Start-WebPreview 'prod' }
            '4' { Start-WebPreview 'local' }
            '5' { Start-LocalBackend }
            '6' { $v = Read-Host "Version (e.g. v0.1.15)"; Invoke-Release $v }
            '7' { Deploy-Worker }
            '8' { Invoke-Smoke }
            '0' { return }
            default { Write-Host "Invalid option." -ForegroundColor Yellow }
        }
    }
}

switch ($Command.ToLowerInvariant()) {
    '' { Show-Menu }
    'help' { Show-Help }
    '-h' { Show-Help }
    '--help' { Show-Help }
    'demo' { Invoke-Demo }
    'test' { Invoke-Tests }
    'web' { Start-WebPreview $(if ($Arg1) { $Arg1 } else { 'prod' }) }
    'backend' { Start-LocalBackend }
    'release' { Invoke-Release $Arg1 }
    'worker-deploy' { Deploy-Worker }
    'smoke' { Invoke-Smoke }
    default {
        Write-Host "Unknown command: $Command" -ForegroundColor Red
        Show-Help
        exit 2
    }
}
