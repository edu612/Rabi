param(
    [string]$Payload,
    [string]$MachinePayload,
    [Parameter(Mandatory = $true)][string]$Output,
    [switch]$Uninstaller
)

$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
$outputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
$version = (Get-Content -Raw -LiteralPath (Join-Path $project 'package.json') | ConvertFrom-Json).version

$engineArgument = '/define:UNINSTALLER'
if (!$Uninstaller) {
    if (!$Payload -or !$MachinePayload) { throw 'Provide the current-user and per-machine NSIS bundles.' }
    $payloadFile, $machineFile = Get-Item -LiteralPath $Payload, $MachinePayload
    foreach ($engine in @($payloadFile, $machineFile)) {
        if ($engine.VersionInfo.ProductName -ne 'Rabi' -or $engine.VersionInfo.ProductVersion -ne $version) {
            throw 'Use Rabi NSIS bundles that match the current package version.'
        }
        if ($engine.FullName -eq $outputPath) { throw 'Choose a different path for the finished setup.' }
    }
    if ($payloadFile.FullName -eq $machineFile.FullName) { throw 'Provide separate bundles for each scope.' }
    $engineArgument = @("/resource:$($payloadFile.FullName),Installer.exe", "/resource:$($machineFile.FullName),MachineInstaller.exe")
}

$framework = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319'
$compiler = Join-Path $framework 'csc.exe'
$work = Join-Path ([IO.Path]::GetTempPath()) ("RabiSetupBuild-" + [guid]::NewGuid().ToString('N'))
New-Item -Path $work -ItemType Directory | Out-Null
try {
    foreach ($language in @('en', 'es')) {
        $catalogPath = Join-Path $project "src/i18n/locales/$language.json"
        $catalog = Get-Content -Raw -Encoding utf8 -LiteralPath $catalogPath | ConvertFrom-Json
        $catalog.installer | Add-Member -NotePropertyName cancel -NotePropertyValue $catalog.common.cancel
        $catalog.installer | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $work "$language.json") -Encoding utf8
    }
    $assemblyInfo = Join-Path $work 'AssemblyInfo.cs'
    $fileTitle = if ($Uninstaller) { 'Rabi Uninstall' } else { 'Rabi Setup' }
    @"
using System.Reflection;
[assembly: AssemblyTitle("$fileTitle")]
[assembly: AssemblyProduct("Rabi")]
[assembly: AssemblyCompany("Mordecai-Edu62")]
[assembly: AssemblyCopyright("Copyright © 2026 Mordecai-Edu62. Based on Bloom © 2026 Sehajveer Singh.")]
[assembly: AssemblyVersion("$version")]
[assembly: AssemblyFileVersion("$version")]
[assembly: AssemblyInformationalVersion("$version")]
"@ | Set-Content -LiteralPath $assemblyInfo -Encoding utf8

    New-Item -Path (Split-Path $outputPath -Parent) -ItemType Directory -Force | Out-Null
    $arguments = @(
        '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/warnaserror+'
        "/out:$outputPath"
        ('/win32icon:' + (Join-Path $project 'src-tauri/icons/icon.ico'))
        ('/reference:' + (Join-Path $framework 'WPF/WindowsBase.dll'))
        ('/reference:' + (Join-Path $framework 'WPF/PresentationCore.dll'))
        ('/reference:' + (Join-Path $framework 'WPF/PresentationFramework.dll'))
        ('/reference:' + (Join-Path $framework 'System.Xaml.dll'))
        ('/reference:' + (Join-Path $framework 'System.Windows.Forms.dll'))
        ('/reference:' + (Join-Path $framework 'System.Web.Extensions.dll'))
        ('/resource:' + (Join-Path $PSScriptRoot 'Setup.xaml') + ',Setup.xaml')
        ('/resource:' + (Join-Path $project 'public/bloom.png') + ',Rabi.png')
        $engineArgument
        "/resource:$work/en.json,en.json"
        "/resource:$work/es.json,es.json"
        (Join-Path $PSScriptRoot 'Setup.cs')
        (Join-Path $PSScriptRoot 'RemovalEngine.cs')
        $assemblyInfo
    )
    & $compiler @arguments
    if ($LASTEXITCODE -ne 0) { throw "Rabi Setup compilation failed ($LASTEXITCODE)." }
    Get-Item -LiteralPath $outputPath
}
finally {
    Remove-Item -LiteralPath (Join-Path $work 'en.json'), (Join-Path $work 'es.json'), (Join-Path $work 'AssemblyInfo.cs') -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $work -ErrorAction SilentlyContinue
}
