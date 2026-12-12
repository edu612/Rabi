param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('\A[A-Za-z0-9][A-Za-z0-9-]*/[A-Za-z0-9][A-Za-z0-9_.-]*\z')]
    [string]$Repository,
    [Parameter(Mandatory = $true)][string]$PublicKeyPath,
    [Parameter(Mandatory = $true)][string]$UninstallerPath,
    [string]$CalendarClientPath,
    [ValidateSet('currentUser','perMachine')][string]$InstallScope = 'currentUser',
    [Parameter(Mandatory = $true)][string]$Output
)

$ErrorActionPreference = 'Stop'
if ($Repository -ieq 'little-systems/bloom') {
    throw 'Choose the GitHub repository for Rabi.'
}

$root = Split-Path -Parent $PSScriptRoot
$package = Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json
$notes = Join-Path $root "releases/$($package.version)/en.md"
if (!(Test-Path -LiteralPath $notes -PathType Leaf) -or [string]::IsNullOrWhiteSpace((Get-Content -Raw -LiteralPath $notes))) {
    throw "Add release notes to releases/$($package.version)/en.md before building the GitHub release."
}

$publicKey = (Get-Content -LiteralPath $PublicKeyPath -Raw).Trim()
$decoded = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($publicKey))
if ($decoded -notmatch '\Auntrusted comment: minisign public key[^\r\n]*\r?\n[A-Za-z0-9+/=]+\s*\z') {
    throw 'Use the .pub file created by the Tauri signer.'
}

$uninstaller = Get-Item -LiteralPath $UninstallerPath
if ($uninstaller.Name -ne 'Rabi-Uninstall.exe' -or $uninstaller.VersionInfo.ProductName -ne 'Rabi') {
    throw 'Build Rabi-Uninstall.exe with installer/build.ps1 -Uninstaller first.'
}
$resources = @{ '../LICENSE' = 'LICENSE.txt' }
$resources[$uninstaller.FullName] = 'Rabi-Uninstall.exe'
if ($CalendarClientPath) {
    $calendarClient = Get-Item -LiteralPath $CalendarClientPath
    $resources[$calendarClient.FullName] = 'google-oauth-client.json'
}

$config = @{
    identifier = 'app.rabi.desktop'
    bundle = @{
        targets = @('nsis')
        createUpdaterArtifacts = $false
        resources = $resources
        windows = @{
            allowDowngrades = $false
            nsis = @{ installerHooks = 'nsis/rabi-maintenance.nsh'; installMode = $InstallScope }
        }
    }
    plugins = @{
        updater = @{
            endpoints = @("https://github.com/$Repository/releases/latest/download/latest.json")
            pubkey = $publicKey
            requireSignedVersion = $true
            windows = @{ installMode = 'quiet' }
        }
    }
}

$config | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $Output -Encoding utf8
