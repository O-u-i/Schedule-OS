$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $repoRoot "src-tauri\tauri.conf.json"
$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$installerName = "$($config.productName)_$($config.version)_x64-setup.exe"
$bundleDirectory = Join-Path $repoRoot "src-tauri\target\release\bundle\nsis"
$source = Join-Path $bundleDirectory $installerName

if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
    throw "Installer not found: $source. Run npm.cmd run tauri:installer first."
}

$destinationDirectory = Join-Path $repoRoot "installers"
New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null
$destination = Join-Path $destinationDirectory $installerName
Copy-Item -LiteralPath $source -Destination $destination -Force
Write-Output "Installer copied to: $destination"
