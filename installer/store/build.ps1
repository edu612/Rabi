[CmdletBinding(DefaultParameterSetName = 'Store')]
param(
    [Parameter(Mandatory, ParameterSetName = 'Store')]
    [ValidatePattern('^[A-Za-z0-9.-]{3,50}$')]
    [string]$IdentityName,

    [Parameter(Mandatory, ParameterSetName = 'Store')]
    [ValidateNotNullOrEmpty()]
    [string]$Publisher,

    [Parameter(Mandatory, ParameterSetName = 'Store')]
    [ValidateNotNullOrEmpty()]
    [string]$PublisherDisplayName,

    [Parameter(ParameterSetName = 'Preview', Mandatory)]
    [switch]$Preview,

    [Parameter(Mandatory)]
    [ValidatePattern('(?i)\.msix$')]
    [string]$Output
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$outputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
if (Test-Path -LiteralPath $outputPath) { throw "Package already exists: $outputPath" }

$sdkRoot = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
$makeAppx = Get-ChildItem -LiteralPath $sdkRoot -Directory |
    Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+$' } |
    Sort-Object { [version]$_.Name } -Descending |
    ForEach-Object { Join-Path $_.FullName 'x64/makeappx.exe' } |
    Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
    Select-Object -First 1
if (!$makeAppx) { throw 'Windows SDK MakeAppx.exe was not found.' }

$packageVersion = [version](Get-Content -LiteralPath (Join-Path $repo 'package.json') -Raw | ConvertFrom-Json).version
$version = '{0}.{1}.{2}.0' -f $packageVersion.Major, $packageVersion.Minor, $packageVersion.Build
[xml]$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'AppxManifest.xml') -Raw
$manifest.Package.Identity.Version = $version
if (!$Preview) {
    $manifest.Package.Identity.Name = $IdentityName
    $manifest.Package.Identity.Publisher = $Publisher
    $manifest.Package.Properties.PublisherDisplayName = $PublisherDisplayName
}

Push-Location -LiteralPath $repo
try {
    $compiler = rustc -vV
    if ($compiler -notcontains 'host: x86_64-pc-windows-msvc') {
        throw 'Build the x64 Store package with an x86_64-pc-windows-msvc Rust toolchain.'
    }
    bun.cmd run tauri build --no-bundle --config src-tauri/tauri.store.conf.json
} finally {
    Pop-Location
}

$exe = Join-Path $repo 'src-tauri/target/release/rabi.exe'
if (!(Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Rabi release binary was not found.' }

New-Item -ItemType Directory -Path (Split-Path -Parent $outputPath) -Force | Out-Null
$workId = [guid]::NewGuid().ToString('N')
$manifestFile = Join-Path ([IO.Path]::GetTempPath()) "Rabi-$workId.AppxManifest.xml"
$mapFile = Join-Path ([IO.Path]::GetTempPath()) "Rabi-$workId.map"
try {
    $manifest.Save($manifestFile)
    $files = [ordered]@{
        'AppxManifest.xml' = $manifestFile
        'rabi.exe' = $exe
        'LICENSE.txt' = (Join-Path $repo 'LICENSE')
    }
    foreach ($asset in 'StoreLogo.png', 'Square150x150Logo.png', 'Square44x44Logo.png') {
        $files["Assets\$asset"] = Join-Path $repo "src-tauri/icons/$asset"
    }
    $mapping = @('[Files]') + @(
        foreach ($entry in $files.GetEnumerator()) {
            '"{0}" "{1}"' -f $entry.Value, $entry.Key
        }
    )
    $mapping | Set-Content -LiteralPath $mapFile -Encoding Unicode
    & $makeAppx pack /f $mapFile /p $outputPath /no
    if ($LASTEXITCODE -ne 0) { throw "MakeAppx failed with exit code $LASTEXITCODE" }

    Get-Item -LiteralPath $outputPath
    Get-FileHash -LiteralPath $outputPath -Algorithm SHA256
} finally {
    foreach ($tempFile in @($mapFile, $manifestFile)) {
        if (Test-Path -LiteralPath $tempFile) { Remove-Item -LiteralPath $tempFile }
    }
}
