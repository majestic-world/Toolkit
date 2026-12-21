#Requires -Version 7.4
# make deploy / make deploy-preview: builds the installer with make dist and publishes it as the Latest release.
param(
    [switch]$DryRun,
    [string]$Make = 'make'
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location (Join-Path $PSScriptRoot '..')

# APP_VERSION in .env is the only version source (csproj, scripts/build.ps1, Setup.iss); same rule as build.ps1.
$match = Select-String -LiteralPath '.env' -Pattern '^APP_VERSION=([0-9]+(\.[0-9]+){1,3})\s*$' | Select-Object -First 1
if (!$match) { throw 'APP_VERSION ausente ou inválido em .env. Use o formato APP_VERSION=3.14.' }

# Installed apps read releases/latest and install its first .exe asset (src/Utilities/AppUpdater.cs).
# Releases up to 3.13 published the installer as L2.Toolkit.Installer.exe (GitHub turns spaces into dots); keep that name.
& "$PSScriptRoot/github-release.ps1" -AppName 'L2 Toolkit' -Repository 'majestic-world/Toolkit' -Branch 'main' `
    -Version $match.Matches[0].Groups[1].Value `
    -Asset 'Setup/L2 Toolkit Installer.exe' -AssetName 'L2.Toolkit.Installer.exe' `
    -Build @($Make, '-s', '--no-print-directory', 'dist') -DryRun:$DryRun
exit $LASTEXITCODE
