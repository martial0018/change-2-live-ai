$ErrorActionPreference = "Stop"

function Read-SecretText([string]$prompt) {
  $secure = Read-Host $prompt -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    $secure.Dispose()
  }
}

$sourceUrl = $null
$targetUrl = $null
$originalSourceUrl = $env:SOURCE_DATABASE_URL
$originalTargetUrl = $env:TARGET_DATABASE_URL
$originalPgBin = $env:PG_BIN
$originalDatabaseUrl = $env:DATABASE_URL
$copySucceeded = $false
$originalLocation = Get-Location
try {
  $sourceUrl = Read-SecretText "Neon direct connection URL (input hidden)"
  $targetUrl = Read-SecretText "Local PostgreSQL URL for a new empty database (input hidden)"
  if ([string]::IsNullOrWhiteSpace($sourceUrl) -or [string]::IsNullOrWhiteSpace($targetUrl)) {
    throw "Both database URLs are required."
  }

  $env:SOURCE_DATABASE_URL = $sourceUrl
  $env:TARGET_DATABASE_URL = $targetUrl

  if (-not (Get-Command pg_dump.exe -ErrorAction SilentlyContinue)) {
    $pgRoot = Join-Path $env:ProgramFiles "PostgreSQL"
    $pgBin = Get-ChildItem -LiteralPath $pgRoot -Directory -ErrorAction SilentlyContinue |
      Where-Object {
        $_.Name -match '^\d+(\.\d+)?$' -and
        (Test-Path (Join-Path $_.FullName "bin\pg_dump.exe")) -and
        (Test-Path (Join-Path $_.FullName "bin\pg_restore.exe"))
      } |
      Sort-Object { [version]$_.Name } -Descending |
      Select-Object -First 1
    if (-not $pgBin) {
      throw "Could not find pg_dump and pg_restore. Install PostgreSQL command-line tools."
    }
    $env:PG_BIN = Join-Path $pgBin.FullName "bin"
  }

  Set-Location (Split-Path -Parent $PSScriptRoot)
  npm run db:copy:local
  if ($LASTEXITCODE -ne 0) {
    throw "The database copy failed. Review the error above; the Neon source was not modified."
  }
  $env:DATABASE_URL = $targetUrl
  $copySucceeded = $true
  Write-Host "This PowerShell window is now configured to use the local database via DATABASE_URL."
} catch {
  Write-Error $_
  exit 1
} finally {
  foreach ($setting in @(
    @{ Name = "SOURCE_DATABASE_URL"; Value = $originalSourceUrl },
    @{ Name = "TARGET_DATABASE_URL"; Value = $originalTargetUrl },
    @{ Name = "PG_BIN"; Value = $originalPgBin }
  )) {
    if ([string]::IsNullOrWhiteSpace($setting.Value)) {
      Remove-Item "Env:\$($setting.Name)" -ErrorAction SilentlyContinue
    } else {
      [Environment]::SetEnvironmentVariable($setting.Name, $setting.Value, "Process")
    }
  }
  if (-not $copySucceeded) {
    if ([string]::IsNullOrWhiteSpace($originalDatabaseUrl)) {
      Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
    } else {
      $env:DATABASE_URL = $originalDatabaseUrl
    }
  }
  $sourceUrl = $null
  $targetUrl = $null
  Set-Location $originalLocation
}
