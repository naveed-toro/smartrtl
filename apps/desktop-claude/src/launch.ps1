# The shortcut and taskbar pin both enter here. A resident copy owns the session.
param([string]$StatusDirectory)
$ErrorActionPreference = 'Stop'
$copies = Join-Path $env:LOCALAPPDATA 'SmartRTL\claude'
$copyName = '^(?<version>\d+\.\d+\.\d+\.\d+)(?:\.r(?<revision>\d+))?$'
$worker = Join-Path $PSScriptRoot 'update-copy.ps1'

function Get-ReadyExe([string]$name) {
    if ($name -notmatch $copyName) { return }
    $version = $Matches.version
    $revision = $Matches.revision
    $dir = Join-Path $copies $name
    try {
        $marker = [IO.File]::ReadAllText((Join-Path $dir 'smartrtl-patched.json')) | ConvertFrom-Json
        $exe = Join-Path $dir 'claude.exe'
        if ($marker.version -eq $version -and $marker.patchRevision -gt 0 -and
            (-not $revision -or $marker.patchRevision -eq [int]$revision) -and
            [IO.File]::Exists($exe) -and [IO.File]::Exists((Join-Path $dir 'resources\app.asar'))) { return $exe }
    } catch { }
}

function Get-ReadyCopy {
    $pointer = Join-Path $copies 'ready-copy.txt'
    if ([IO.File]::Exists($pointer)) {
        try {
            $exe = Get-ReadyExe ([IO.File]::ReadAllText($pointer).Trim())
            if ($exe) { return $exe }
        } catch { }  # fall back to a completed directory if the pointer is being replaced
    }
    # A pre-existing install has only a version directory and its completion marker.
    $dirs = Get-ChildItem -LiteralPath $copies -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match $copyName } |
        Sort-Object { [version]($_.Name -replace '\.r\d+$', '') }, LastWriteTime -Descending
    foreach ($dir in $dirs) {
        $exe = Get-ReadyExe $dir.Name
        if ($exe) { return $exe }
    }
}

function Get-RunningCopy {
    foreach ($process in (Get-Process -Name Claude -ErrorAction SilentlyContinue)) {
        $exe = $process.Path
        if (-not $exe) { continue }
        $dir = [IO.Path]::GetDirectoryName($exe)
        if ([IO.Path]::GetDirectoryName($dir) -eq $copies -and [IO.Path]::GetFileName($dir) -match $copyName) {
            return $exe
        }
    }
}

$built = $false
while ($true) {
    $runningExe = Get-RunningCopy
    $copyExe = $runningExe
    if (-not $copyExe) { $copyExe = Get-ReadyCopy }
    if ($copyExe) { break }
    if ($built) { throw 'No completed Claude (SmartRTL) copy is available.' }
    & $worker -WaitForBuild
    $built = $true
}

$previousStatus = $env:SMARTRTL_STATUS_DIRECTORY
try {
    if ($StatusDirectory) {
        New-Item -ItemType Directory -Path $StatusDirectory -Force | Out-Null
        $env:SMARTRTL_STATUS_DIRECTORY = (Resolve-Path -LiteralPath $StatusDirectory).Path
    }
    # With the same package identity Claude delivers a second launch to its existing window.
    Invoke-CommandInDesktopPackage -PackageFamilyName 'Claude_pzs8sxrjxfjjc' -AppId 'Claude' -Command $copyExe -PreventBreakaway
} finally { $env:SMARTRTL_STATUS_DIRECTORY = $previousStatus }

if (-not $runningExe) {
    $launched = Split-Path (Split-Path $copyExe -Parent) -Leaf
    try {
        Start-Process -FilePath 'powershell.exe' -WindowStyle Hidden -ArgumentList (
            '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -LaunchedCopy "{1}"' -f $worker, $launched)
    } catch { Write-Warning "Could not start the background update check: $_" }
}
